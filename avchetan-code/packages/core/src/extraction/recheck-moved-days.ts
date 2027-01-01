import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { createLogger, localDate } from '@avchetan/shared';
import { z } from 'zod';
import { movedByOldCheck } from './date-check';

const log = createLogger('extraction');

/** Whether this device has looked for activities on a wrong day (local, not synced). */
export const MOVED_DAYS_SETTING = defineSetting('extraction.recheckedDays', z.boolean(), false);

/**
 * Once per device after the update to v0.12.0: entries whose activity the old date check moved
 * to a past weekday ("Met Priya, slides by Monday" on last Monday) are organized again. What
 * the person edited stays, as always. Returns how many were queued.
 */
export async function recheckMovedDaysOnce(store: ClientStore): Promise<number> {
  if (await MOVED_DAYS_SETTING.load(store.db)) return 0;
  const rows = await store.queries.activitiesDatedBack(store.db);
  const moved = rows.filter((row) =>
    movedByOldCheck({
      loggedDate: row.loggedDate,
      own: `${row.title} ${row.notes ?? ''}`,
      entry: row.entry ?? '',
      today: localDate(row.capturedAt, row.capturedTz),
    }),
  );
  const ids = new Set(moved.map((row) => row.rawLogId));
  await store.write(async (tx) => {
    for (const id of ids) await store.repos.rawLogs.requeue(tx, id);
    await MOVED_DAYS_SETTING.save(tx, true, store.clock.now());
  });
  if (ids.size > 0)
    log.info('entries on a wrong day queued to organize again', { count: ids.size });
  return ids.size;
}
