import { devices, focusBlocks, screenBuckets, serverMeta } from '@avchetan/db/pg';
import { type Clock, createLogger, createLoop, type Loop, type Scheduler } from '@avchetan/shared';
import type { PullResponse } from '@avchetan/sync/protocol';
import { and, eq, isNull, lt, lte, min } from 'drizzle-orm';
import type { ServerDb } from '../db/client';
import { serverDeviceIdOf } from '../device-keys';
import { toInstant } from './read-pull';
import { withSyncWrite } from './with-sync-write';

const log = createLogger('purge');

const DAY_MS = 86_400_000;
/** A deletion is kept at least this long, well past the 7 daily backups. */
export const PURGE_AFTER_DAYS = 30;

/** The only synced tables with a purge (ADR-0043); everything else keeps its tombstones. */
const PURGED_TABLES = [screenBuckets, focusBlocks] as const;

/**
 * Removes deleted screen time for good (ADR-0043): rows deleted more than 30 days ago that every
 * device not removed has pulled past, the server's own included. A device that missed a deletion
 * would still hold the live row, so one silent device holds the purge back, however long it
 * takes. Returns how many rows went.
 */
export function purgeScreenTime(db: ServerDb, serverId: string, now: string): Promise<number> {
  const cutoff = new Date(Date.parse(now) - PURGE_AFTER_DAYS * DAY_MS).toISOString();
  return withSyncWrite(db, async (tx) => {
    const [{ pulledByAll } = { pulledByAll: null }] = await tx
      .select({ pulledByAll: min(devices.lastPullCursor) })
      .from(devices)
      .where(isNull(devices.removedAt));
    if (pulledByAll === null) return 0;

    const [meta] = await tx
      .select({ through: serverMeta.screenPurgedThrough })
      .from(serverMeta)
      .where(eq(serverMeta.serverId, serverId));
    let through = meta?.through ?? 0;
    let before = cutoff;
    let rows = 0;
    for (const table of PURGED_TABLES) {
      const purged = await tx
        .delete(table)
        .where(and(lt(table.deletedAt, cutoff), lte(table.serverSeq, pulledByAll)))
        .returning({ seq: table.serverSeq });
      rows += purged.length;
      for (const { seq } of purged) through = Math.max(through, seq);

      const [left] = await tx.select({ oldest: min(table.deletedAt) }).from(table);
      const oldest = left?.oldest ? toInstant(left.oldest) : cutoff;
      if (oldest < before) before = oldest;
    }
    await tx
      .update(serverMeta)
      .set({ screenPurgedBefore: before, screenPurgedThrough: through })
      .where(eq(serverMeta.serverId, serverId));
    return rows;
  });
}

/** What a pull tells the device about the purge; nothing before its first run. */
export async function loadScreenTimePurged(
  db: ServerDb,
  serverId: string,
): Promise<Pick<PullResponse, 'purgedBefore' | 'purgedThrough'>> {
  const [meta] = await db
    .select({ before: serverMeta.screenPurgedBefore, through: serverMeta.screenPurgedThrough })
    .from(serverMeta)
    .where(eq(serverMeta.serverId, serverId));
  if (!meta?.before || meta.through === null) return {};
  return { purgedBefore: toInstant(meta.before), purgedThrough: meta.through };
}

/** Runs the purge at the start and once a day. */
export function createScreenTimePurge(options: {
  db: ServerDb;
  serverId: string;
  clock: Clock;
  scheduler: Scheduler;
}): Loop {
  const { db, serverId, clock, scheduler } = options;
  return createLoop({
    name: 'purge',
    async run() {
      const rows = await purgeScreenTime(db, serverId, clock.now());
      if (rows > 0) log.info('purged deleted screen time', { rows });
      return 'idle';
    },
    intervalMs: DAY_MS,
    backoff: { minMs: 60_000, maxMs: 3_600_000 },
    scheduler,
    log,
  });
}

/**
 * A hub with no model runs no device of its own. The one it had stops pulling, so it would hold
 * the purge back for good, and nobody could remove it: it isn't in the Devices list. It comes
 * back when the hub has a model again (`registerServerDevice`).
 */
export async function retireServerDevice(
  db: ServerDb,
  serverId: string,
  now: string,
): Promise<void> {
  await db
    .update(devices)
    .set({ removedAt: now })
    .where(and(eq(devices.id, serverDeviceIdOf(serverId)), isNull(devices.removedAt)));
}
