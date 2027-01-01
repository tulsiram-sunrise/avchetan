import { and, eq, lte, sql } from 'drizzle-orm';
import { activities, rawLogs } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';

/**
 * Activities the AI put on a day before the one their entry was written on, as the person left
 * them: what the date check before v0.12.0 may have moved (core's `movedByOldCheck`).
 */
export async function activitiesDatedBack(db: ClientDb) {
  return db
    .select({
      rawLogId: rawLogs.id,
      entry: rawLogs.content,
      capturedAt: rawLogs.capturedAt,
      capturedTz: rawLogs.capturedTz,
      title: activities.title,
      notes: activities.notes,
      loggedDate: activities.loggedDate,
    })
    .from(activities)
    .innerJoin(rawLogs, eq(rawLogs.id, activities.rawLogId))
    .where(
      and(
        live(activities),
        live(rawLogs),
        eq(rawLogs.status, 'processed'),
        eq(activities.isUserEdited, false),
        // The UTC date is at most a day off the local one, which the caller compares with.
        lte(activities.loggedDate, sql`substr(${rawLogs.capturedAt}, 1, 10)`),
      ),
    );
}
