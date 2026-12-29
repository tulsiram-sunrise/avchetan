import { and, count, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';
import { purgeCutoff } from '../schema/screen-time-purge';
import { screenCatchUp, syncOutbox } from '../schema/sqlite/tables';
import { chunks, MAX_BOUND } from './chunks';
import type { Tx } from './database';
import { getSyncState, setSyncState } from './local';
import { SYNCED_TABLES, type SyncedTableName } from './synced';

/**
 * The purge of deleted screen time on a device (ADR-0043), the only code that removes rows of
 * synced tables for good. A row waiting in the outbox always stays: the hub hasn't had it.
 */
const PURGED_TABLES = [
  'screen_buckets',
  'screen_days',
  'focus_blocks',
] as const satisfies readonly SyncedTableName[];
type PurgedTable = (typeof PURGED_TABLES)[number];

const waitingIn = (tx: Tx, name: PurgedTable) =>
  tx.select({ id: syncOutbox.recordId }).from(syncOutbox).where(eq(syncOutbox.tableName, name));

async function dropTombstones(tx: Tx, before: string): Promise<number> {
  let rows = 0;
  for (const name of PURGED_TABLES) {
    const table = SYNCED_TABLES[name];
    const dropped = await tx
      .delete(table)
      .where(and(lt(table.deletedAt, before), notInArray(table.id, waitingIn(tx, name))))
      .returning({ id: table.id });
    rows += dropped.length;
  }
  return rows;
}

/**
 * After a pull: the hub keeps no screen time deleted before `purgedBefore`, so this device drops
 * its own. Looks only when the hub's answer changed, which is about once a day.
 */
export async function dropPurged(tx: Tx, purgedBefore: string): Promise<number> {
  if ((await getSyncState(tx, 'screen_purged_before')) === purgedBefore) return 0;
  await setSyncState(tx, 'screen_purged_before', purgedBefore);
  return dropTombstones(tx, purgedBefore);
}

/**
 * Standalone: 30 days are enough, with nobody to wait for. Only on a device that has never
 * synced. One that has may meet its hub again, which must hear of deletions made since.
 */
export async function purgeStandalone(tx: Tx, now: string): Promise<number> {
  if (await getSyncState(tx, 'server_id')) return 0;
  // Whole days, so it looks once a day.
  const before = `${purgeCutoff(now).slice(0, 10)}T00:00:00.000Z`;
  if ((await getSyncState(tx, 'screen_purged_before')) === before) return 0;
  await setSyncState(tx, 'screen_purged_before', before);
  for (const name of PURGED_TABLES) {
    const table = SYNCED_TABLES[name];
    // Every change waits in the outbox here. No hub ever had these rows, so none needs telling.
    const old = tx.select({ id: table.id }).from(table).where(lt(table.deletedAt, before));
    await tx
      .delete(syncOutbox)
      .where(and(eq(syncOutbox.tableName, name), inArray(syncOutbox.recordId, old)));
  }
  return dropTombstones(tx, before);
}

/**
 * At a pull's first answer: whether the hub purged deletions this device never heard of, because
 * it was removed (or its data came from an old backup) meanwhile. `held` is the cursor up to
 * which it had everything. If so, everything is pulled again, and each row the hub has had from
 * this device is listed until the hub sends it.
 */
export async function noticePurge(tx: Tx, purgedThrough: number, held: number): Promise<boolean> {
  const known = Number((await getSyncState(tx, 'screen_purged_through')) || 0);
  if (purgedThrough <= known) return false;
  await setSyncState(tx, 'screen_purged_through', String(purgedThrough));
  // At 0 it is pulling everything already, and holds nothing the hub gave it.
  if (held === 0 || held >= purgedThrough) return false;

  await tx.delete(screenCatchUp);
  for (const name of PURGED_TABLES) {
    const table = SYNCED_TABLES[name];
    await tx.run(
      sql`insert into ${screenCatchUp} (table_name, record_id)
          select ${name}, id from ${table}
          where id not in (select record_id from ${syncOutbox} where table_name = ${name})`,
    );
  }
  // The pull of everything (sync engine) starts from the beginning.
  await setSyncState(tx, 'pulled_columns', '');
  await setSyncState(tx, 'refill_cursor', '');
  return true;
}

/** Rows of a pulled page: the hub still has them. */
export async function confirmRows(
  tx: Tx,
  rows: readonly { table: string; id: string }[],
): Promise<void> {
  const [listed] = await tx.select({ value: count() }).from(screenCatchUp);
  if (!listed?.value) return;
  for (const name of PURGED_TABLES) {
    const ids = rows.filter(({ table }) => table === name).map(({ id }) => id);
    for (const part of chunks(ids, MAX_BOUND)) {
      await tx
        .delete(screenCatchUp)
        .where(and(eq(screenCatchUp.tableName, name), inArray(screenCatchUp.recordId, part)));
    }
  }
}

/** Once everything is pulled: rows the hub had and no longer sent were deleted and purged. */
export async function dropUnconfirmed(tx: Tx): Promise<number> {
  let rows = 0;
  for (const name of PURGED_TABLES) {
    const table = SYNCED_TABLES[name];
    const listed = tx
      .select({ id: screenCatchUp.recordId })
      .from(screenCatchUp)
      .where(eq(screenCatchUp.tableName, name));
    const dropped = await tx
      .delete(table)
      .where(and(inArray(table.id, listed), notInArray(table.id, waitingIn(tx, name))))
      .returning({ id: table.id });
    rows += dropped.length;
  }
  await tx.delete(screenCatchUp);
  return rows;
}
