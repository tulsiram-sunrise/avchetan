import type { LocalDate } from '@avchetan/shared';
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { activities, entities, entityMentions, rawLogs, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { DataScope } from '../privacy';
import { type Entity, PROMISE_ROLES } from '../repos/entities';
import type { Task } from '../repos/tasks';
import { isOpenTask, taskState } from '../repos/tasks';
import { live } from '../synced';
import { liveLogs } from './facts';
import { type EntitySummary, summarize } from './summary';

/** Promises: tasks linked to a person, owed to or by them, and one person's page. */

export type PromiseDirection = 'i_owe' | 'owed_to_me' | 'both';
export type PromiseStatus = 'open' | 'done' | 'overdue' | 'all';

export type PromiseItem = {
  task: Task;
  role: 'owed_to' | 'owed_by';
  entity: Pick<Entity, 'id' | 'name'>;
};

/** Tasks linked to a person as a promise, in either direction. */
export async function promises(
  db: ClientDb,
  options: DataScope & {
    today: LocalDate;
    entityIds?: readonly string[] | undefined;
    direction: PromiseDirection;
    status: PromiseStatus;
    limit?: number;
  },
): Promise<PromiseItem[]> {
  const roles =
    options.direction === 'i_owe'
      ? (['owed_to'] as const)
      : options.direction === 'owed_to_me'
        ? (['owed_by'] as const)
        : PROMISE_ROLES;
  const rows = await db
    .select({ task: tasks, role: entityMentions.role, id: entities.id, name: entities.name })
    .from(entityMentions)
    .innerJoin(tasks, eq(tasks.id, entityMentions.targetId))
    .innerJoin(entities, eq(entities.id, entityMentions.entityId))
    .where(
      and(
        live(entityMentions),
        live(tasks),
        live(entities),
        eq(entityMentions.targetType, 'task'),
        inArray(entityMentions.role, [...roles]),
        options.entityIds ? inArray(entityMentions.entityId, [...options.entityIds]) : undefined,
      ),
    );
  const logs = await liveLogs(
    db,
    rows.flatMap((row) => (row.task.rawLogId ? [row.task.rawLogId] : [])),
  );
  const items: PromiseItem[] = [];
  for (const row of rows) {
    const { task } = row;
    if (task.rawLogId) {
      const log = logs.get(task.rawLogId);
      if (!log) continue;
      if (log.privacy !== 'normal' && !options.includePrivate) continue;
    }
    const open = isOpenTask(task);
    const overdue = open && task.dueDate !== null && task.dueDate < options.today;
    if (options.status === 'open' && !open) continue;
    if (options.status === 'done' && taskState(task) !== 'done') continue;
    if (options.status === 'overdue' && !overdue) continue;
    items.push({
      task,
      role: row.role as PromiseItem['role'],
      entity: { id: row.id, name: row.name },
    });
  }
  items.sort(
    (a, b) =>
      Number(!isOpenTask(a.task)) - Number(!isOpenTask(b.task)) ||
      Number(a.task.dueDate === null) - Number(b.task.dueDate === null) ||
      (a.task.dueDate ?? '').localeCompare(b.task.dueDate ?? '') ||
      (b.task.completedAt ?? '').localeCompare(a.task.completedAt ?? '') ||
      a.task.createdAt.localeCompare(b.task.createdAt),
  );
  return options.limit ? items.slice(0, options.limit) : items;
}

export type PromiseLink = { role: 'owed_to' | 'owed_by'; entity: Pick<Entity, 'id' | 'name'> };

/**
 * Promise links of these tasks (or of every task), for showing *Promise to Rahul* /
 * *Waiting on Aman* on a task.
 */
export async function promiseLinks(
  db: ClientDb,
  taskIds?: readonly string[],
): Promise<Map<string, PromiseLink[]>> {
  const links = new Map<string, PromiseLink[]>();
  if (taskIds?.length === 0) return links;
  const rows = await db
    .select({
      taskId: entityMentions.targetId,
      role: entityMentions.role,
      id: entities.id,
      name: entities.name,
    })
    .from(entityMentions)
    .innerJoin(entities, eq(entities.id, entityMentions.entityId))
    .where(
      and(
        live(entityMentions),
        live(entities),
        eq(entityMentions.targetType, 'task'),
        taskIds ? inArray(entityMentions.targetId, [...taskIds]) : undefined,
        inArray(entityMentions.role, [...PROMISE_ROLES]),
      ),
    )
    .orderBy(entities.name);
  for (const row of rows) {
    const list = links.get(row.taskId) ?? [];
    list.push({ role: row.role as 'owed_to' | 'owed_by', entity: { id: row.id, name: row.name } });
    links.set(row.taskId, list);
  }
  return links;
}

/**
 * Open tasks you wait on someone for that were due on `day` or before: the daily brief lists
 * them apart from your own rolled-over tasks.
 */
export async function waitingDue(
  db: ClientDb,
  options: DataScope & { day: LocalDate },
): Promise<PromiseItem[]> {
  const open = await promises(db, {
    ...options,
    today: options.day,
    direction: 'owed_to_me',
    status: 'open',
  });
  return open.filter((item) => item.task.dueDate !== null && item.task.dueDate <= options.day);
}

/** IDs of tasks you are waiting on someone for (`owed_by`), open or done. */
export async function waitingTaskIds(db: ClientDb): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ id: entityMentions.targetId })
    .from(entityMentions)
    .innerJoin(entities, eq(entities.id, entityMentions.entityId))
    .where(
      and(
        live(entityMentions),
        live(entities),
        eq(entityMentions.targetType, 'task'),
        eq(entityMentions.role, 'owed_by'),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

export type PersonDetail = EntitySummary & {
  open: PromiseItem[];
  done: PromiseItem[];
};

/** One person's page: summary, open promises in both directions, and done ones. */
export async function personDetail(
  db: ClientDb,
  options: DataScope & { id: string; today: LocalDate },
): Promise<PersonDetail | undefined> {
  const entity = await db
    .select()
    .from(entities)
    .where(and(live(entities), eq(entities.id, options.id)))
    .get();
  if (!entity) return undefined;
  const [summary] = await summarize(db, [entity], options);
  const all = await promises(db, {
    ...options,
    entityIds: [entity.id],
    direction: 'both',
    status: 'all',
  });
  const base: EntitySummary = summary ?? {
    entity,
    lastSeen: null,
    lastMentioned: null,
    rawLogIds: [],
    youOwe: 0,
    waitingOn: 0,
    overdue: 0,
    onlyPrivate: false,
  };
  return {
    ...base,
    open: all.filter((item) => isOpenTask(item.task)),
    done: all.filter((item) => !isOpenTask(item.task)),
  };
}

/**
 * Entries organized by an older prompt (`extraction_version` below `version`) that have a task
 * and name a person: organizing them again may find promises (people-and-promises.md). Oldest
 * first.
 */
export async function entriesToRecheckForPromises(
  db: ClientDb,
  options: { version: number },
): Promise<string[]> {
  // One query with subqueries: it used to read every mention, then send the IDs back as
  // parameters (thousands with years of entries; most of the People page's first load).
  const people = db
    .select({ id: entities.id })
    .from(entities)
    .where(and(live(entities), eq(entities.kind, 'person')));
  const mentionedOf = (type: 'raw_log' | 'activity' | 'task') =>
    db
      .select({ id: entityMentions.targetId })
      .from(entityMentions)
      .where(
        and(
          live(entityMentions),
          eq(entityMentions.targetType, type),
          inArray(entityMentions.entityId, people),
        ),
      );
  const viaActivities = db
    .select({ id: sql<string>`${activities.rawLogId}` })
    .from(activities)
    .where(
      and(
        live(activities),
        isNotNull(activities.rawLogId),
        inArray(activities.id, mentionedOf('activity')),
      ),
    );
  const viaTasks = db
    .select({ id: sql<string>`${tasks.rawLogId}` })
    .from(tasks)
    .where(and(live(tasks), isNotNull(tasks.rawLogId), inArray(tasks.id, mentionedOf('task'))));
  const rows = await db
    .select({ id: rawLogs.id })
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.status, 'processed'),
        or(isNull(rawLogs.extractionVersion), lt(rawLogs.extractionVersion, options.version)),
        or(
          inArray(rawLogs.id, mentionedOf('raw_log')),
          inArray(rawLogs.id, viaActivities),
          inArray(rawLogs.id, viaTasks),
        ),
        inArray(
          rawLogs.id,
          db
            .select({ id: sql<string>`${tasks.rawLogId}` })
            .from(tasks)
            .where(and(live(tasks), isNotNull(tasks.rawLogId))),
        ),
      ),
    )
    .orderBy(rawLogs.capturedAt, rawLogs.id);
  return rows.map((row) => row.id);
}
