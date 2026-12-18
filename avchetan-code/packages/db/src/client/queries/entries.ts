import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import type { RawLogStatus } from '../../schema/enums';
import {
  activities,
  categories,
  entities,
  entityMentions,
  rawLogs,
  tasks,
} from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { DataScope } from '../privacy';
import type { Activity } from '../repos/activities';
import { PROMISE_ROLES, type PromiseRole } from '../repos/entities';
import type { RawLog } from '../repos/raw-logs';
import type { Task } from '../repos/tasks';
import { live } from '../synced';
import { notSystem } from './helpers';

export type RawLogCursor = { capturedAt: string; id: string };

/** Newest raw logs first; pass the last row as `before` for the next page. */
export function recentRawLogs(
  db: ClientDb,
  options: { limit: number; before?: RawLogCursor },
): Promise<RawLog[]> {
  const { before } = options;
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        before
          ? or(
              lt(rawLogs.capturedAt, before.capturedAt),
              and(eq(rawLogs.capturedAt, before.capturedAt), lt(rawLogs.id, before.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(rawLogs.capturedAt), desc(rawLogs.id))
    .limit(options.limit);
}

export type RawLogDetail = { rawLog: RawLog; activities: Activity[]; tasks: Task[] };

/** A raw log with the activities and tasks extracted from it. */
export async function rawLogDetail(db: ClientDb, id: string): Promise<RawLogDetail | undefined> {
  const rawLog = await db
    .select()
    .from(rawLogs)
    .where(and(live(rawLogs), eq(rawLogs.id, id)))
    .get();
  if (!rawLog) return undefined;
  const [children, todo] = await Promise.all([
    db
      .select()
      .from(activities)
      .where(and(live(activities), eq(activities.rawLogId, id)))
      .orderBy(asc(activities.ordinal), asc(activities.createdAt)),
    db
      .select()
      .from(tasks)
      .where(and(live(tasks), eq(tasks.rawLogId, id)))
      .orderBy(asc(tasks.ordinal), asc(tasks.createdAt)),
  ]);
  return { rawLog, activities: children, tasks: todo };
}

/** An item of a corrected entry: as it is now, or deleted by the user (`deleted`). */
export type CorrectedItem = {
  id: string;
  title: string;
  deleted: boolean;
  userEdited: boolean;
};

export type CorrectedActivity = CorrectedItem & {
  categorySlug: string | null;
  metrics: Record<string, unknown>;
};

export type CorrectedTask = CorrectedItem & {
  dueDate: string | null;
  /** Live promise links: the user owes `owed_to` people, waits on `owed_by` ones. */
  promises: { person: string; role: PromiseRole }[];
  /** The user removed its promise links by hand ("Not a promise"). */
  notPromise: boolean;
};

/** An entry whose extracted items the user edited or deleted: one correction example. */
export type CorrectedEntry = {
  rawLog: Pick<RawLog, 'id' | 'content' | 'capturedAt' | 'capturedTz' | 'privacy'>;
  /** When the latest of its items was corrected. */
  correctedAt: string;
  activities: CorrectedActivity[];
  tasks: CorrectedTask[];
};

/**
 * Entries the user corrected, most recently corrected first (ADR-0027): live, processed, not
 * forgotten. Their items are the live ones plus extracted ones the user deleted; items removed
 * by re-extraction are left out (they are not user-edited).
 */
export async function correctedEntries(
  db: ClientDb,
  options: DataScope & { limit: number },
): Promise<CorrectedEntry[]> {
  const corrected = (table: typeof activities | typeof tasks) =>
    db
      .select({ rawLogId: table.rawLogId, at: sql<string>`max(${table.updatedAt})` })
      .from(table)
      .where(
        and(
          eq(table.origin, 'extraction'),
          eq(table.isUserEdited, true),
          isNotNull(table.rawLogId),
        ),
      )
      .groupBy(table.rawLogId);
  const latest = new Map<string, string>();
  const [fromActivities, fromTasks] = await Promise.all([corrected(activities), corrected(tasks)]);
  for (const { rawLogId, at } of [...fromActivities, ...fromTasks]) {
    if (rawLogId && (latest.get(rawLogId) ?? '') < at) latest.set(rawLogId, at);
  }
  if (latest.size === 0) return [];

  const logs = await db
    .select({
      id: rawLogs.id,
      content: rawLogs.content,
      capturedAt: rawLogs.capturedAt,
      capturedTz: rawLogs.capturedTz,
      privacy: rawLogs.privacy,
    })
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.status, 'processed'),
        isNull(rawLogs.exampleForgottenAt),
        inArray(rawLogs.id, [...latest.keys()]),
        options.includePrivate ? undefined : eq(rawLogs.privacy, 'normal'),
      ),
    );
  const chosen = logs
    .map((rawLog) => ({ rawLog, correctedAt: latest.get(rawLog.id) as string }))
    .sort(
      (a, b) =>
        b.correctedAt.localeCompare(a.correctedAt) || b.rawLog.id.localeCompare(a.rawLog.id),
    )
    .slice(0, options.limit);
  if (chosen.length === 0) return [];

  const ids = chosen.map((c) => c.rawLog.id);
  const shown = (table: typeof activities | typeof tasks) =>
    and(
      inArray(table.rawLogId, ids),
      or(live(table), and(eq(table.origin, 'extraction'), eq(table.isUserEdited, true))),
    );
  const [activityRows, taskRows] = await Promise.all([
    db
      .select({ activity: activities, categorySlug: categories.slug })
      .from(activities)
      .leftJoin(categories, eq(categories.id, activities.categoryId))
      .where(shown(activities))
      .orderBy(asc(activities.ordinal), asc(activities.createdAt)),
    db.select().from(tasks).where(shown(tasks)).orderBy(asc(tasks.ordinal), asc(tasks.createdAt)),
  ]);
  // Promise links teach too (feature audit bug 8): live ones, and those removed by hand.
  const promiseRows =
    taskRows.length === 0
      ? []
      : await db
          .select({
            taskId: entityMentions.targetId,
            role: entityMentions.role,
            deleted: entityMentions.deletedAt,
            person: entities.name,
          })
          .from(entityMentions)
          .innerJoin(entities, eq(entities.id, entityMentions.entityId))
          .where(
            and(
              eq(entityMentions.targetType, 'task'),
              inArray(
                entityMentions.targetId,
                taskRows.map((task) => task.id),
              ),
              inArray(entityMentions.role, [...PROMISE_ROLES]),
              live(entities),
            ),
          );

  return chosen.map(({ rawLog, correctedAt }) => ({
    rawLog,
    correctedAt,
    activities: activityRows
      .filter(({ activity }) => activity.rawLogId === rawLog.id)
      .map(({ activity, categorySlug }) => ({
        id: activity.id,
        title: activity.title,
        deleted: activity.deletedAt !== null,
        userEdited: activity.isUserEdited,
        categorySlug,
        metrics: activity.metrics,
      })),
    tasks: taskRows
      .filter((task) => task.rawLogId === rawLog.id)
      .map((task) => ({
        id: task.id,
        title: task.title,
        deleted: task.deletedAt !== null,
        userEdited: task.isUserEdited,
        dueDate: task.dueDate,
        ...promisesOf(task, promiseRows),
      })),
  }));
}

function promisesOf(
  task: Task,
  rows: readonly { taskId: string; role: string; deleted: string | null; person: string }[],
): Pick<CorrectedTask, 'promises' | 'notPromise'> {
  const own = rows.filter((row) => row.taskId === task.id);
  const promises = own
    .filter((row) => row.deleted === null)
    .map((row) => ({ person: row.person, role: row.role as PromiseRole }));
  const removed = own.some((row) => row.deleted !== null);
  return { promises, notPromise: task.isUserEdited && promises.length === 0 && removed };
}

/** What was extracted from these logs, for showing under each entry. */
export async function extractedFrom(
  db: ClientDb,
  rawLogIds: readonly string[],
): Promise<{ activities: Activity[]; tasks: Task[] }> {
  if (rawLogIds.length === 0) return { activities: [], tasks: [] };
  const [children, todo] = await Promise.all([
    db
      .select()
      .from(activities)
      .where(and(live(activities), inArray(activities.rawLogId, [...rawLogIds])))
      .orderBy(asc(activities.ordinal)),
    db
      .select()
      .from(tasks)
      .where(and(live(tasks), inArray(tasks.rawLogId, [...rawLogIds])))
      .orderBy(asc(tasks.ordinal)),
  ]);
  return { activities: children, tasks: todo };
}

/** Raw logs by ID, in no particular order. */
export function logsById(
  db: ClientDb,
  ids: readonly string[],
  scope: DataScope,
): Promise<RawLog[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        inArray(rawLogs.id, [...ids]),
        scope.includePrivate ? undefined : eq(rawLogs.privacy, 'normal'),
      ),
    );
}

/** Logs that need a look: waiting, failed or skipped. Newest first. */
export function logsWithStatus(
  db: ClientDb,
  statuses: readonly RawLogStatus[],
  limit = 200,
): Promise<RawLog[]> {
  return db
    .select()
    .from(rawLogs)
    .where(and(live(rawLogs), inArray(rawLogs.status, [...statuses])))
    .orderBy(desc(rawLogs.capturedAt))
    .limit(limit);
}

/** How many activities each category has. */
export async function categoryUsage(db: ClientDb): Promise<Map<string, number>> {
  const rows = await db
    .select({ categoryId: activities.categoryId, value: count() })
    .from(activities)
    .where(and(live(activities), notSystem()))
    .groupBy(activities.categoryId);
  return new Map(rows.map((row) => [row.categoryId, row.value]));
}

/** One activity by ID, deleted or not: a derived row's history decides whether to make it again. */
export function activityById(db: ClientDb, id: string): Promise<Activity | undefined> {
  return db.select().from(activities).where(eq(activities.id, id)).get();
}

/**
 * Live entries organized with a prompt older than `version` whose text holds any of `words`
 * (lowercase, matched anywhere): to organize again when a newer prompt reads them better
 * (v0.5.0: amounts spent, sleep hours). Private ones too: they are organized by a model on the
 * user's own hardware only, as always.
 */
export async function olderEntriesMentioning(
  db: ClientDb,
  options: { version: number; words: readonly string[] },
): Promise<string[]> {
  if (options.words.length === 0) return [];
  const rows = await db
    .select({ id: rawLogs.id })
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.status, 'processed'),
        or(isNull(rawLogs.extractionVersion), lt(rawLogs.extractionVersion, options.version)),
        or(...options.words.map((word) => like(sql`lower(${rawLogs.content})`, `%${word}%`))),
      ),
    );
  return rows.map((row) => row.id);
}
