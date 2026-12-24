import { type LocalDate, localDate } from '@avchetan/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { MentionRole } from '../../schema/enums';
import { activities, entityMentions, rawLogs, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { DataScope } from '../privacy';
import { type Entity, PROMISE_ROLES } from '../repos/entities';
import { openTaskWhere } from '../repos/tasks';
import { live } from '../synced';
import { type MentionFact, maxDay, mentionFacts } from './facts';

/** A person or thing summed up from their mentions: counts, last seen, open promises. */

/** A person on a list (People, search): the summary without their entries. */
export type PersonSummary = Omit<EntitySummary, 'rawLogIds'>;

/**
 * `summarize` in SQL, for lists: one row per person instead of every mention (8,661 rows for
 * 30 people with 50,000 entries, read across the desktop's IPC). Same rules: mentions of deleted
 * items or of items whose entry was deleted don't count, private ones only with
 * `includePrivate`, and a day is the activity's date, else the entry's capture day in its own
 * zone (the latest `captured_at|captured_tz` sorts as text, so its zone comes with it).
 */
export async function summarizeInSql(
  db: ClientDb,
  list: Entity[],
  options: DataScope & { today: LocalDate },
): Promise<PersonSummary[]> {
  if (list.length === 0) return [];
  const type = entityMentions.targetType;
  const role = entityMentions.role;
  const entryId = sql`case ${type}
    when 'raw_log' then ${entityMentions.targetId}
    when 'activity' then ${activities.rawLogId}
    else ${tasks.rawLogId} end`;
  const counts = sql`case ${type}
    when 'raw_log' then ${rawLogs.id} is not null
    when 'activity' then ${activities.id} is not null
      and (${activities.rawLogId} is null or ${rawLogs.id} is not null)
    else ${tasks.id} is not null and (${tasks.rawLogId} is null or ${rawLogs.id} is not null) end`;
  const isPrivate = sql`(${rawLogs.id} is not null and ${rawLogs.privacy} <> 'normal')`;
  const captured = sql`${rawLogs.capturedAt} || '|' || ${rawLogs.capturedTz}`;
  const latest = (onlyWith: boolean) => ({
    day: sql<string | null>`max(case when ${type} = 'activity'
      ${onlyWith ? sql`and ${role} = 'with'` : sql``} then ${activities.loggedDate} end)`,
    capture: sql<string | null>`max(case when ${type} <> 'activity'
      ${onlyWith ? sql`and ${role} = 'with'` : sql``} then ${captured} end)`,
  });
  const open = (promise: 'owed_to' | 'owed_by', overdue: boolean) =>
    sql<number>`count(distinct case when ${role} = ${promise} and ${tasks.id} is not null
      and ${tasks.completedAt} is null and ${tasks.cancelledAt} is null
      ${overdue ? sql`and ${tasks.dueDate} < ${options.today}` : sql``} then ${tasks.id} end)`;
  const seen = latest(true);
  const mentioned = latest(false);
  const rows = await db
    .select({
      entityId: entityMentions.entityId,
      seenDay: seen.day,
      seenCapture: seen.capture,
      mentionedDay: mentioned.day,
      mentionedCapture: mentioned.capture,
      youOwe: open('owed_to', false),
      waitingOn: open('owed_by', false),
      overdueOwed: open('owed_to', true),
      overdueWaiting: open('owed_by', true),
      allPrivate: sql<number>`min(${isPrivate})`,
    })
    .from(entityMentions)
    .leftJoin(
      activities,
      and(eq(type, 'activity'), eq(activities.id, entityMentions.targetId), live(activities)),
    )
    .leftJoin(tasks, and(eq(type, 'task'), eq(tasks.id, entityMentions.targetId), live(tasks)))
    .leftJoin(rawLogs, and(eq(rawLogs.id, entryId), live(rawLogs)))
    .where(
      and(
        live(entityMentions),
        inArray(
          entityMentions.entityId,
          list.map((entity) => entity.id),
        ),
        counts,
        options.includePrivate ? undefined : sql`not ${isPrivate}`,
      ),
    )
    .groupBy(entityMentions.entityId);

  const captureDay = (value: string | null) => {
    if (!value) return null;
    const [instant, zone] = value.split('|');
    return instant && zone ? localDate(instant, zone) : null;
  };
  const byId = new Map(list.map((entity) => [entity.id, entity]));
  return rows.flatMap((row) => {
    const entity = byId.get(row.entityId);
    if (!entity) return [];
    return [
      {
        entity,
        lastSeen: maxDay(row.seenDay, captureDay(row.seenCapture)),
        lastMentioned: maxDay(row.mentionedDay, captureDay(row.mentionedCapture)),
        youOwe: Number(row.youOwe),
        waitingOn: Number(row.waitingOn),
        overdue: Number(row.overdueOwed) + Number(row.overdueWaiting),
        onlyPrivate: Number(row.allPrivate) === 1,
      },
    ];
  });
}

export type EntitySummary = {
  entity: Entity;
  /** Latest day they were mentioned as `with` (you were together or talked). */
  lastSeen: LocalDate | null;
  /** Latest day of any mention. */
  lastMentioned: LocalDate | null;
  /** Entries that mention them, newest first. */
  rawLogIds: string[];
  /** Open promises: tasks you owe them, tasks you wait on them for, and how many are overdue. */
  youOwe: number;
  waitingOn: number;
  overdue: number;
  /** Every mention is from a private entry (only with `includePrivate`). */
  onlyPrivate: boolean;
};

export async function summarize(
  db: ClientDb,
  list: Entity[],
  options: DataScope & { today: LocalDate },
): Promise<EntitySummary[]> {
  const facts = await mentionFacts(
    db,
    list.map((entity) => entity.id),
    options,
  );
  const promiseTaskIds = facts
    .filter((fact) => fact.targetType === 'task' && isPromiseRole(fact.role))
    .map((fact) => fact.targetId);
  const openTasks = promiseTaskIds.length
    ? await db
        .select({ id: tasks.id, dueDate: tasks.dueDate })
        .from(tasks)
        .where(and(live(tasks), openTaskWhere(), inArray(tasks.id, promiseTaskIds)))
    : [];
  const openById = new Map(openTasks.map((task) => [task.id, task]));
  const logDays = new Map<string, LocalDate | null>();
  // Grouped once: filtering every fact for each person was people × mentions.
  const factsOf = new Map<string, MentionFact[]>();
  for (const fact of facts) {
    const group = factsOf.get(fact.entityId);
    if (group) group.push(fact);
    else factsOf.set(fact.entityId, [fact]);
  }

  const summaries: EntitySummary[] = [];
  for (const entity of list) {
    const mine = factsOf.get(entity.id) ?? [];
    if (mine.length === 0) continue;
    const summary: EntitySummary = {
      entity,
      lastSeen: null,
      lastMentioned: null,
      rawLogIds: [],
      youOwe: 0,
      waitingOn: 0,
      overdue: 0,
      onlyPrivate: mine.every((fact) => fact.private),
    };
    const logs = new Set<string>();
    const promises = new Set<string>();
    for (const fact of mine) {
      summary.lastMentioned = maxDay(summary.lastMentioned, fact.day);
      if (fact.role === 'with') summary.lastSeen = maxDay(summary.lastSeen, fact.day);
      if (fact.rawLogId) {
        logs.add(fact.rawLogId);
        logDays.set(fact.rawLogId, maxDay(logDays.get(fact.rawLogId) ?? null, fact.day));
      }
      const open = fact.targetType === 'task' ? openById.get(fact.targetId) : undefined;
      const key = `${fact.role}:${fact.targetId}`;
      if (!open || !isPromiseRole(fact.role) || promises.has(key)) continue;
      promises.add(key);
      if (fact.role === 'owed_to') summary.youOwe += 1;
      else summary.waitingOn += 1;
      if (open.dueDate && open.dueDate < options.today) summary.overdue += 1;
    }
    summary.rawLogIds = [...logs].sort(
      (a, b) => (logDays.get(b) ?? '').localeCompare(logDays.get(a) ?? '') || b.localeCompare(a),
    );
    summaries.push(summary);
  }
  return summaries;
}

export const isPromiseRole = (role: MentionRole): role is 'owed_to' | 'owed_by' =>
  (PROMISE_ROLES as readonly MentionRole[]).includes(role);
