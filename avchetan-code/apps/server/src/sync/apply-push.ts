import { PG_SYNCED_TABLES, type PgSyncedTableName, rawLogs } from '@avchetan/db/pg';
import { createLogger } from '@avchetan/shared';
import {
  isSyncedTable,
  MAX_CLOCK_SKEW_MS,
  type PushRequest,
  type PushResponse,
  SYNCED_ROW_SCHEMAS,
} from '@avchetan/sync/protocol';
import { getTableColumns, inArray, sql } from 'drizzle-orm';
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

/** Postgres takes 65,535 bound values in one statement; half of that keeps each one small. */
const MAX_BOUND = 30_000;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    out.push(items.slice(start, start + size));
  }
  return out;
}

/**
 * Rows that can share one statement: the same table and the same fields. The row schemas fill
 * in fields a row leaves out, so a table's rows normally form one group; grouping by fields too
 * means a multi-row insert never sets a field a row didn't send to the column's default.
 * Should an id come twice, only its newest copy is written: Postgres refuses to update a row
 * twice in one statement.
 */
function statementGroups(accepted: readonly Accepted[]): Accepted[][] {
  const groups = new Map<string, Map<string, Accepted>>();
  for (const change of accepted) {
    const columns = getTableColumns(PG_SYNCED_TABLES[change.table]);
    const fields = Object.keys(change.row).filter((key) => Object.hasOwn(columns, key));
    const key = `${change.table}:${fields.sort().join(',')}`;
    const byId = groups.get(key) ?? new Map<string, Accepted>();
    const kept = byId.get(change.row.id);
    if (!kept || Date.parse(change.row.updatedAt) >= Date.parse(kept.row.updatedAt)) {
      byId.set(change.row.id, change);
    }
    groups.set(key, byId);
  }
  return [...groups.values()].map((byId) => [...byId.values()]);
}

/**
 * Last-Write-Wins in the database, for rows of one table with the same fields: one statement
 * per few hundred rows. `COLLATE "C"` compares device IDs byte by byte like the clients do; a
 * locale's order could pick a different winner on each side. Returns the ids that lost.
 */
async function upsertGroup(tx: ServerDb, group: readonly Accepted[], signer: string) {
  const [first] = group;
  if (!first) return new Set<string>();
  const name = first.table;
  const table = PG_SYNCED_TABLES[name];
  const columns = getTableColumns(table);
  const set = Object.fromEntries(
    replacedColumns(name, first.row).map(([key, column]) => [key, sql.raw(`excluded."${column}"`)]),
  );
  const fields = Object.keys(first.row).filter((key) => Object.hasOwn(columns, key));
  const lost = new Set<string>();
  for (const part of chunks(group, Math.max(1, Math.floor(MAX_BOUND / fields.length)))) {
    const values = part.map(({ row }) => Object.fromEntries(fields.map((key) => [key, row[key]])));
    const written = await tx
      .insert(table as typeof rawLogs)
      .values(values as never)
      .onConflictDoUpdate({
        target: table.id,
        set: { ...set, serverSeq: sql`nextval('sync_seq')` },
        where: sql`(excluded.updated_at, excluded.updated_by_device collate "C") > (${table.updatedAt}, ${table.updatedByDevice} collate "C")`,
      })
      .returning({ id: table.id });
    const done = new Set(written.map(({ id }) => id));
    const skipped = part.filter(({ row }) => !done.has(row.id));
    if (skipped.length === 0) continue;
    // Not written: the same version again (a retried push), or another device's newer one.
    const pushed = sql.join(
      skipped.map(({ row }) => sql`(${row.id}::uuid, ${row.updatedAt}::timestamptz)`),
      sql`, `,
    );
    const newer = (await tx.execute(
      sql`select t.id from ${table} t join (values ${pushed}) as p(id, at) on t.id = p.id
          where (t.updated_at, t.updated_by_device collate "C") > (p.at, ${signer} collate "C")`,
    )) as { rows: { id: string }[] };
    for (const { id } of newer.rows) lost.add(id);
  }
  return lost;
}

/** A raw log's content never changes once written: a push that differs is logged (IDs only). */
async function reportChangedContent(tx: ServerDb, rows: readonly WireRow[]): Promise<void> {
  for (const part of chunks(rows, MAX_BOUND)) {
    const pushed = new Map(part.map((row) => [row.id, row.content]));
    const stored = await tx
      .select({ id: rawLogs.id, content: rawLogs.content })
      .from(rawLogs)
      .where(inArray(rawLogs.id, [...pushed.keys()]));
    for (const { id, content } of stored) {
      if (content !== pushed.get(id)) log.error('pushed raw log has different content', { id });
    }
  }
}

/**
 * Rows that lost Last-Write-Wins are acked too: the conflict is resolved. They are marked
 * `lost`, so the device can keep a hand edit that lost (ADR-0034). Each table's rows go in
 * together (security spec §6), under the one sync lock.
 */
export async function applyPush(
  db: ServerDb,
  changes: PushRequest['changes'],
  now: string,
  /** The device that signed the push. */
  signer: string,
): Promise<PushResponse> {
  const { accepted, rejected } = sortChanges(changes, Date.parse(now), signer);
  const lost = new Set<string>();
  await withSyncWrite(db, async (tx) => {
    const rawLogRows = accepted.filter((change) => change.table === 'raw_logs');
    if (rawLogRows.length > 0)
      await reportChangedContent(
        tx,
        rawLogRows.map(({ row }) => row),
      );
    for (const group of statementGroups(accepted)) {
      const table = group[0]?.table;
      for (const id of await upsertGroup(tx, group, signer)) lost.add(`${table}:${id}`);
    }
  });
  return {
    acked: accepted.map((change) => ({
      table: change.table,
      id: change.row.id,
      ...(lost.has(`${change.table}:${change.row.id}`) ? { lost: true } : {}),
    })),
    rejected,
    serverTime: now,
  };
}
