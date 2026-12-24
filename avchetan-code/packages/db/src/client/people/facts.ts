import { type LocalDate, localDate } from '@avchetan/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { MentionRole } from '../../schema/enums';
import { activities, entityMentions, rawLogs, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { DataScope } from '../privacy';
import type { RawLog } from '../repos/raw-logs';
import { live } from '../synced';

/** Live mentions, resolved to the entries they came from (people and promises). */

/** One live mention, resolved to the entry it came from. */
export type MentionFact = {
  entityId: string;
  role: MentionRole;
  targetType: 'raw_log' | 'activity' | 'task';
  targetId: string;
  rawLogId: string | null;
  /** The local day it happened: the activity's date, else the entry's capture day. */
  day: LocalDate | null;
  /** From a private entry. */
  private: boolean;
};

type LogInfo = Pick<RawLog, 'id' | 'capturedAt' | 'capturedTz' | 'privacy'>;

export async function liveLogs(
  db: ClientDb,
  ids: readonly string[],
): Promise<Map<string, LogInfo>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: rawLogs.id,
      capturedAt: rawLogs.capturedAt,
      capturedTz: rawLogs.capturedTz,
      privacy: rawLogs.privacy,
    })
    .from(rawLogs)
    .where(and(live(rawLogs), inArray(rawLogs.id, [...new Set(ids)])));
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The live mentions of these entities, with the entry and day each comes from. Mentions of
 * deleted targets are dropped; with `includePrivate: false`, so are those from private entries.
 */
export async function mentionFacts(
  db: ClientDb,
  entityIds: readonly string[],
  scope: DataScope,
): Promise<MentionFact[]> {
  if (entityIds.length === 0) return [];
  // One query: each mention with its live activity or task and the live entry behind it. (It
  // used to read each kind by ID, the entries with one parameter per mentioned entry: 346 ms
  // for the People page with 50,000 entries, finding-and-using-data.md §9.)
  const entryId = sql<string | null>`case ${entityMentions.targetType}
    when 'raw_log' then ${entityMentions.targetId}
    when 'activity' then ${activities.rawLogId}
    else ${tasks.rawLogId} end`;
  const rows = await db
    .select({
      entityId: entityMentions.entityId,
      role: entityMentions.role,
      targetType: entityMentions.targetType,
      targetId: entityMentions.targetId,
      activityId: activities.id,
      activityLogId: activities.rawLogId,
      activityDay: activities.loggedDate,
      taskId: tasks.id,
      taskLogId: tasks.rawLogId,
      logId: rawLogs.id,
      capturedAt: rawLogs.capturedAt,
      capturedTz: rawLogs.capturedTz,
      privacy: rawLogs.privacy,
    })
    .from(entityMentions)
    .leftJoin(
      activities,
      and(
        eq(entityMentions.targetType, 'activity'),
        eq(activities.id, entityMentions.targetId),
        live(activities),
      ),
    )
    .leftJoin(
      tasks,
      and(
        eq(entityMentions.targetType, 'task'),
        eq(tasks.id, entityMentions.targetId),
        live(tasks),
      ),
    )
    .leftJoin(rawLogs, and(eq(rawLogs.id, entryId), live(rawLogs)))
    .where(and(live(entityMentions), inArray(entityMentions.entityId, [...entityIds])));

  const facts: MentionFact[] = [];
  for (const row of rows) {
    let rawLogId: string | null;
    let day: LocalDate | null;
    const captureDay =
      row.capturedAt && row.capturedTz ? localDate(row.capturedAt, row.capturedTz) : null;
    if (row.targetType === 'raw_log') {
      if (!row.logId) continue;
      rawLogId = row.targetId;
      day = captureDay;
    } else if (row.targetType === 'activity') {
      if (!row.activityId) continue;
      rawLogId = row.activityLogId;
      day = row.activityDay;
    } else {
      if (!row.taskId) continue;
      rawLogId = row.taskLogId;
      day = rawLogId ? captureDay : null;
    }
    // An item whose entry was deleted goes with it.
    if (rawLogId && !row.logId) continue;
    const isPrivate = rawLogId ? row.privacy !== 'normal' : false;
    if (isPrivate && !scope.includePrivate) continue;
    facts.push({
      entityId: row.entityId,
      role: row.role,
      targetType: row.targetType,
      targetId: row.targetId,
      rawLogId,
      day,
      private: isPrivate,
    });
  }
  return facts;
}

export const maxDay = (a: LocalDate | null, b: LocalDate | null) =>
  a && b ? (a > b ? a : b) : (a ?? b);
