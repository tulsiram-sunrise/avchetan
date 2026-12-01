import { PG_SYNCED_TABLES, type PgSyncedTableName, rawLogs } from '@avchetan/db/pg';
import { createLogger } from '@avchetan/shared';
import {
  isSyncedTable,
  MAX_CLOCK_SKEW_MS,
  type PushRequest,
  type PushResponse,
  SYNCED_ROW_SCHEMAS,
} from '@avchetan/sync/protocol';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { ServerDb } from '../db/client';
import { withSyncWrite } from './with-sync-write';

const log = createLogger('sync');

type WireRow = Record<string, unknown> & { id: string; updatedAt: string };
type Accepted = { table: PgSyncedTableName; row: WireRow };

const rowId = (row: unknown) => {
  const id = (row as { id?: unknown } | null)?.id;
  return typeof id === 'string' ? id : '';
};

/**
 * Checks every change, so one bad row can't sink the rest of the batch. Each row is stamped as
 * written by the device that signed the push (R28): a device can't win ties as another.
 */
function sortChanges(changes: PushRequest['changes'], nowMs: number, signer: string) {
  const accepted: Accepted[] = [];
  const rejected: PushResponse['rejected'] = [];
  for (const { table, row } of changes) {
    const id = rowId(row);
    if (!isSyncedTable(table)) {
      rejected.push({ table, id, code: 'unknown_table', message: 'Not a synced table' });
      continue;
    }
    const parsed = SYNCED_ROW_SCHEMAS[table]?.safeParse(row);
    if (!parsed?.success) {
      const fields = parsed?.error.issues.length ?? 0;
      rejected.push({ table, id, code: 'validation', message: `${fields} invalid fields` });
      continue;
    }
    const wire = { ...(parsed.data as WireRow), updatedByDevice: signer };
    if (Date.parse(wire.updatedAt) > nowMs + MAX_CLOCK_SKEW_MS) {
      rejected.push({ table, id, code: 'clock_skew', message: "The device's clock is ahead" });
      continue;
    }
    accepted.push({ table: table as PgSyncedTableName, row: wire });
  }
  return { accepted, rejected };
}

/**
 * The row's fields an update replaces, each with its column name. Only real columns: a field
 * the table doesn't have is left out rather than written as `excluded."undefined"`, which
 * would fail the whole batch's transaction.
 */
export function replacedColumns(
  name: PgSyncedTableName,
  row: Record<string, unknown>,
): [key: string, column: string][] {
  const columns = getTableColumns(PG_SYNCED_TABLES[name]) as Record<string, { name: string }>;
  return Object.keys(row).flatMap((key): [string, string][] => {
    // Who first wrote a row never changes (R28), and a raw log's content never changes once
    // written, so the stored values always stay.
    if (key === 'id' || key === 'originDeviceId' || (name === 'raw_logs' && key === 'content')) {
      return [];
    }
    const column = Object.hasOwn(columns, key) ? columns[key]?.name : undefined;
    return column ? [[key, column]] : [];
  });
}

/**
 * Last-Write-Wins in the database. `COLLATE "C"` compares device IDs byte by byte like the
 * clients do; a locale's order could pick a different winner on each side.
 */
async function upsert(tx: ServerDb, { table: name, row }: Accepted): Promise<boolean> {
  const table = PG_SYNCED_TABLES[name];
  const set = Object.fromEntries(
    replacedColumns(name, row).map(([key, column]) => [key, sql.raw(`excluded."${column}"`)]),
  );
  const columns = getTableColumns(table);
  const values = Object.fromEntries(
    Object.entries(row).filter(([key]) => Object.hasOwn(columns, key)),
  );
  const written = await tx
    .insert(table as typeof rawLogs)
    .values(values as never)
    .onConflictDoUpdate({
      target: table.id,
      set: { ...set, serverSeq: sql`nextval('sync_seq')` },
      where: sql`(excluded.updated_at, excluded.updated_by_device collate "C") > (${table.updatedAt}, ${table.updatedByDevice} collate "C")`,
    })
    .returning({ id: table.id });
  if (written.length > 0) return false;
  // Not written: the same version again (a retried push), or another device's newer one.
  const [stored] = await tx
    .select({
      newer: sql<boolean>`(${table.updatedAt}, ${table.updatedByDevice} collate "C") > (${row.updatedAt}::timestamptz, ${row.updatedByDevice} collate "C")`,
    })
    .from(table as typeof rawLogs)
    .where(eq(table.id, row.id));
  return stored?.newer === true;
}

async function reportChangedContent(tx: ServerDb, row: WireRow): Promise<void> {
  const [stored] = await tx
    .select({ content: rawLogs.content })
    .from(rawLogs)
    .where(eq(rawLogs.id, row.id));
  if (stored && stored.content !== row.content) {
    log.error('pushed raw log has different content', { id: row.id });
  }
}

/**
 * Rows that lost Last-Write-Wins are acked too: the conflict is resolved. They are marked
 * `lost`, so the device can keep a hand edit that lost (ADR-0034).
 */
export async function applyPush(
  db: ServerDb,
  changes: PushRequest['changes'],
  now: string,
  /** The device that signed the push. */
  signer: string,
): Promise<PushResponse> {
  const { accepted, rejected } = sortChanges(changes, Date.parse(now), signer);
  const lost = new Set<Accepted>();
  await withSyncWrite(db, async (tx) => {
    for (const change of accepted) {
      if (change.table === 'raw_logs') await reportChangedContent(tx, change.row);
      if (await upsert(tx, change)) lost.add(change);
    }
  });
  return {
    acked: accepted.map((change) => ({
      table: change.table,
      id: change.row.id,
      ...(lost.has(change) ? { lost: true } : {}),
    })),
    rejected,
    serverTime: now,
  };
}
