import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { focusBlocks, screenBuckets, screenDays } from '../../schema/sqlite/tables';
import { chunks, MAX_BOUND } from '../chunks';
import type { Tx } from '../database';
import { live, type RepoDeps, softDeleteSynced } from '../synced';
import { appKey, appSchema, instantSchema, localDateSchema, parse } from './screen-time-schema';

/** Deleting screen time: days, this device's time, an app. Deleted time never comes back. */

/** What a deleted hour keeps of its app and its time: nothing. */
export const BLANK_BUCKET = {
  app: '',
  appName: '',
  contextName: null,
  tagPaths: [],
  activeSec: 0,
  switchCount: 0,
  maxStreakSec: 0,
};

/**
 * Deletes buckets and blanks what they said (app, name, minutes, tags), in the same transaction: a
 * deleted row stays as a tombstone so the deletion syncs, but it no longer tells which app was
 * used or for how long. A bucket that gets time again is written in full (`addTime`).
 */
export async function deleteBuckets(
  tx: Tx,
  deps: RepoDeps,
  ids: readonly string[],
): Promise<string[]> {
  const deleted: string[] = [];
  // In runs: *Everything* can be a year of hours, past what one statement may bind.
  for (const run of chunks(ids, MAX_BOUND)) {
    const done = await softDeleteSynced(tx, deps, screenBuckets, run);
    if (done.length === 0) continue;
    await tx.update(screenBuckets).set(BLANK_BUCKET).where(inArray(screenBuckets.id, done));
    deleted.push(...done);
  }
  return deleted;
}

/** Deletes folded days and blanks them, like buckets. */
export async function deleteScreenDays(
  tx: Tx,
  deps: RepoDeps,
  ids: readonly string[],
): Promise<string[]> {
  const deleted: string[] = [];
  for (const run of chunks(ids, MAX_BOUND)) {
    const done = await softDeleteSynced(tx, deps, screenDays, run);
    if (done.length === 0) continue;
    await tx
      .update(screenDays)
      .set({ ...BLANK_BUCKET, eveningSec: 0, morningSec: 0 })
      .where(inArray(screenDays.id, done));
    deleted.push(...done);
  }
  return deleted;
}

/** Deletes focus blocks and blanks their app and length; a deleted block never comes back. */
async function deleteFocusBlocks(
  tx: Tx,
  deps: RepoDeps,
  ids: readonly string[],
): Promise<string[]> {
  const deleted: string[] = [];
  for (const run of chunks(ids, MAX_BOUND)) {
    const done = await softDeleteSynced(tx, deps, focusBlocks, run);
    if (done.length === 0) continue;
    await tx
      .update(focusBlocks)
      .set({ app: null, activeSec: 0 })
      .where(inArray(focusBlocks.id, done));
    deleted.push(...done);
  }
  return deleted;
}

export function screenTimeForget(deps: RepoDeps) {
  return {
    /**
     * Deletes every device's screen time from `from` to `to` (local dates, both included):
     * hours, folded days and focus blocks are soft-deleted, and the deletion syncs. `buckets`
     * counts hours and folded days.
     */
    async deleteDays(
      tx: Tx,
      from: string,
      to: string,
    ): Promise<{ buckets: number; focusBlocks: number }> {
      parse(z.object({ from: localDateSchema, to: localDateSchema }), { from, to });
      const buckets = await tx
        .select({ id: screenBuckets.id })
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, from),
            lte(screenBuckets.loggedDate, to),
          ),
        );
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            gte(focusBlocks.loggedDate, from),
            lte(focusBlocks.loggedDate, to),
          ),
        );
      const days = await tx
        .select({ id: screenDays.id })
        .from(screenDays)
        .where(
          and(live(screenDays), gte(screenDays.loggedDate, from), lte(screenDays.loggedDate, to)),
        );
      const deletedDays = await deleteScreenDays(
        tx,
        deps,
        days.map((row) => row.id),
      );
      const deletedBuckets = await deleteBuckets(
        tx,
        deps,
        buckets.map((row) => row.id),
      );
      const deletedBlocks = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return {
        buckets: deletedBuckets.length + deletedDays.length,
        focusBlocks: deletedBlocks.length,
      };
    },

    /**
     * **Forget the last hour**: deletes this device's buckets for these local hours and its focus
     * blocks that ended after `since` (a UTC instant). Other devices' time stays.
     */
    async forgetOwn(
      tx: Tx,
      hours: readonly { loggedDate: string; hour: number }[],
      since: string,
    ): Promise<{ buckets: number; focusBlocks: number }> {
      parse(instantSchema, since);
      const bucketIds: string[] = [];
      for (const { loggedDate, hour } of hours) {
        const rows = await tx
          .select({ id: screenBuckets.id })
          .from(screenBuckets)
          .where(
            and(
              live(screenBuckets),
              eq(screenBuckets.deviceId, deps.deviceId),
              eq(screenBuckets.loggedDate, loggedDate),
              eq(screenBuckets.hour, hour),
            ),
          );
        bucketIds.push(...rows.map((row) => row.id));
      }
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            eq(focusBlocks.deviceId, deps.deviceId),
            gte(focusBlocks.endedAt, since),
          ),
        );
      const buckets = await deleteBuckets(tx, deps, bucketIds);
      const deleted = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return { buckets: buckets.length, focusBlocks: deleted.length };
    },

    /**
     * **Ignore app**: deletes the app's past time on every device (case ignored), with the focus
     * blocks named after it. Blocks that follow a project stay: they hold other apps' time too.
     */
    async deleteApp(tx: Tx, app: string): Promise<{ buckets: number; focusBlocks: number }> {
      const key = appKey(parse(appSchema, app));
      const buckets = await tx
        .select({ id: screenBuckets.id })
        .from(screenBuckets)
        .where(and(live(screenBuckets), sql`lower(${screenBuckets.app}) = ${key}`));
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            isNull(focusBlocks.projectId),
            sql`lower(${focusBlocks.app}) = ${key}`,
          ),
        );
      const days = await tx
        .select({ id: screenDays.id })
        .from(screenDays)
        .where(and(live(screenDays), sql`lower(${screenDays.app}) = ${key}`));
      const deletedDays = await deleteScreenDays(
        tx,
        deps,
        days.map((row) => row.id),
      );
      const deletedBuckets = await deleteBuckets(
        tx,
        deps,
        buckets.map((row) => row.id),
      );
      const deletedBlocks = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return {
        buckets: deletedBuckets.length + deletedDays.length,
        focusBlocks: deletedBlocks.length,
      };
    },
  };
}
