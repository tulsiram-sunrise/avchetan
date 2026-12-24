import { and, asc, count, eq, gt, gte, inArray, isNull, lt, min, ne, or, sql } from 'drizzle-orm';
import { syncOutbox } from '../schema/sqlite/tables';
import { chunks, groupBy, MAX_BOUND } from './chunks';
import { isConflictTable, recordConflict } from './conflicts';
import type { ClientDb, Tx } from './database';
import { type Row, SYNCED_TABLES, type SyncedTable, type SyncedTableName } from './synced';

/** After this many rejections a change waits for the user instead of being sent again. */
export const MAX_OUTBOX_ATTEMPTS = 10;

/**
 * The hub doesn't know the row's table yet: it runs an older version (R40). Such a change waits
 * without using up tries, and is sent again once the hub's version changes.
 */
export const WAITING_FOR_HUB = 'unknown_table';

/** Not waiting for a newer hub: `last_error` is anything else, or none. */
const notWaitingForHub = or(
  isNull(syncOutbox.lastError),
  ne(syncOutbox.lastError, WAITING_FOR_HUB),
);

export type OutboxEntry = {
  tableName: SyncedTableName;
  recordId: string;
  enqueuedAt: string;
  attempts: number;
  /** Made by hand (ADR-0034). */
  byUser: boolean;
};

/** Where a walk through the outbox got to: the last entry it read. */
export type OutboxPosition = Pick<OutboxEntry, 'enqueuedAt' | 'tableName' | 'recordId'>;

/**
 * Oldest pending outbox pointers first (the sync engine reads current rows for them). With
 * `after`, only those after that entry, so one push walks the outbox once and a refused row is
 * sent once per sync, not once per batch.
 */
export async function listOutbox(
  db: ClientDb,
  limit = 500,
  after?: OutboxPosition,
): Promise<OutboxEntry[]> {
  const rows = await db
    .select({
      tableName: syncOutbox.tableName,
      recordId: syncOutbox.recordId,
      enqueuedAt: syncOutbox.enqueuedAt,
      attempts: syncOutbox.attempts,
      byUser: syncOutbox.byUser,
    })
    .from(syncOutbox)
    .where(
      and(
        lt(syncOutbox.attempts, MAX_OUTBOX_ATTEMPTS),
        notWaitingForHub,
        after
          ? or(
              gt(syncOutbox.enqueuedAt, after.enqueuedAt),
              and(
                eq(syncOutbox.enqueuedAt, after.enqueuedAt),
                or(
                  gt(syncOutbox.tableName, after.tableName),
                  and(
                    eq(syncOutbox.tableName, after.tableName),
                    gt(syncOutbox.recordId, after.recordId),
                  ),
                ),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(asc(syncOutbox.enqueuedAt), asc(syncOutbox.tableName), asc(syncOutbox.recordId))
    .limit(limit);
  return rows as OutboxEntry[];
}

/** Changes the server refused too often, for the "sync issue" notice. */
export async function stuckOutboxCount(db: ClientDb): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(syncOutbox)
    .where(gte(syncOutbox.attempts, MAX_OUTBOX_ATTEMPTS));
  return row?.value ?? 0;
}

/** Changes waiting for the hub to be updated (WAITING_FOR_HUB), for *Update your hub*. */
export async function waitingForHubCount(db: ClientDb): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(syncOutbox)
    .where(eq(syncOutbox.lastError, WAITING_FOR_HUB));
  return row?.value ?? 0;
}

/** Sends the changes waiting for a newer hub again: its version changed. Returns how many. */
export async function retryWaitingForHub(tx: Tx): Promise<number> {
  const rows = await tx
    .update(syncOutbox)
    .set({ lastError: null })
    .where(eq(syncOutbox.lastError, WAITING_FOR_HUB))
    .returning({ recordId: syncOutbox.recordId });
  return rows.length;
}

/**
 * Entries waiting to be sent, and since when the oldest has waited, for the warning when a
 * device can't reach its hub (docs/product/finding-and-using-data.md#5-hub-unreachable-warning).
 * Changes the server refused count as stuck instead (stuckOutboxCount).
 */
export async function waitingEntries(
  db: ClientDb,
): Promise<{ count: number; oldestAt: string | null }> {
  const [row] = await db
    .select({ value: count(), oldestAt: min(syncOutbox.enqueuedAt) })
    .from(syncOutbox)
    .where(and(eq(syncOutbox.tableName, 'raw_logs'), lt(syncOutbox.attempts, MAX_OUTBOX_ATTEMPTS)));
  return { count: row?.value ?? 0, oldestAt: row?.oldestAt ?? null };
}

/** The key `readOutboxRows` files a row under. */
export const outboxKey = (tableName: string, recordId: string) => `${tableName}:${recordId}`;

/**
 * The current row for each pointer, which is what gets pushed, by `outboxKey`: one query per
 * table and few hundred ids, not one per row (on the PC each query is a call into Rust). A row
 * can't be missing, only tombstoned.
 */
export async function readOutboxRows(
  db: ClientDb,
  entries: readonly Pick<OutboxEntry, 'tableName' | 'recordId'>[],
): Promise<Map<string, Row<SyncedTable>>> {
  const found = new Map<string, Row<SyncedTable>>();
  for (const [tableName, group] of groupBy(entries, (entry) => entry.tableName)) {
    const table = SYNCED_TABLES[tableName];
    for (const part of chunks(group, MAX_BOUND)) {
      const ids = part.map((entry) => entry.recordId);
      const rows = (await db
        .select()
        .from(table)
        .where(inArray(table.id, ids))) as Row<SyncedTable>[];
      for (const row of rows) found.set(outboxKey(tableName, row.id), row);
    }
  }
  return found;
}

/**
 * Keeps refused changes in the outbox, each one attempt closer to waiting for the user: one
 * statement per table and error code. A table the hub doesn't know yet uses up no try: the change
 * waits for the hub to be updated (WAITING_FOR_HUB).
 */
export async function rejectOutbox(
  tx: Tx,
  entries: readonly { tableName: SyncedTableName; recordId: string; code: string }[],
): Promise<void> {
  const groups = groupBy(entries, ({ tableName, code }) => `${tableName}|${code}`);
  for (const group of groups.values()) {
    const [{ tableName, code }] = group as [(typeof group)[number]];
    for (const part of chunks(group, MAX_BOUND)) {
      await tx
        .update(syncOutbox)
        .set(
          code === WAITING_FOR_HUB
            ? { lastError: code }
            : { attempts: sql`${syncOutbox.attempts} + 1`, lastError: code },
        )
        .where(
          and(
            eq(syncOutbox.tableName, tableName),
            inArray(
              syncOutbox.recordId,
              part.map((entry) => entry.recordId),
            ),
          ),
        );
    }
  }
}

/** Each acked pointer binds its id and when it was queued. */
const ACKS_PER_STATEMENT = Math.floor(MAX_BOUND / 2);

/**
 * Remove acknowledged pointers — only if they weren't re-enqueued after being read, so an
 * edit made while a push was in flight is not lost (docs/architecture/sync-protocol.md). One
 * statement per table and few hundred pointers.
 */
export async function ackOutbox(
  tx: Tx,
  entries: readonly (Pick<OutboxEntry, 'tableName' | 'recordId' | 'enqueuedAt'> & {
    /**
     * The server kept another device's newer version (ADR-0034): for a hand edit, the row as it
     * was pushed is kept as a conflict at `lost.at`.
     */
    lost?: { row: Record<string, unknown> & { id: string }; byUser: boolean; at: string };
  })[],
): Promise<number> {
  let removed = 0;
  for (const [tableName, group] of groupBy(entries, (entry) => entry.tableName)) {
    for (const part of chunks(group, ACKS_PER_STATEMENT)) {
      const pointers = sql.join(
        part.map(({ recordId, enqueuedAt }) => sql`(${recordId}, ${enqueuedAt})`),
        sql`, `,
      );
      const deleted = await tx
        .delete(syncOutbox)
        .where(
          and(
            eq(syncOutbox.tableName, tableName),
            sql`(${syncOutbox.recordId}, ${syncOutbox.enqueuedAt}) in (values ${pointers})`,
          ),
        )
        .returning({ recordId: syncOutbox.recordId });
      removed += deleted.length;
      if (!isConflictTable(tableName)) continue;
      // Only a pointer still waiting: a change made since will be pushed and win.
      const gone = new Set(deleted.map((row) => row.recordId));
      for (const { recordId, lost } of part) {
        if (lost?.byUser && gone.has(recordId)) {
          await recordConflict(tx, tableName, lost.row, lost.at);
        }
      }
    }
  }
  return removed;
}

export async function removeOutboxEntry(
  tx: Tx,
  tableName: SyncedTableName,
  recordId: string,
): Promise<void> {
  await tx
    .delete(syncOutbox)
    .where(and(eq(syncOutbox.tableName, tableName), eq(syncOutbox.recordId, recordId)));
}

/**
 * Points the outbox at every row of every synced table, deleted ones included. A device that
 * moves to a new server (a cloud server, a rebuilt hub) sends its whole history this way;
 * pointers already waiting keep their place and attempts.
 */
export async function enqueueEverything(tx: Tx, enqueuedAt: string): Promise<void> {
  for (const [tableName, table] of Object.entries(SYNCED_TABLES)) {
    await tx.run(
      sql`insert into ${syncOutbox} (table_name, record_id, enqueued_at, attempts)
          select ${tableName}, id, ${enqueuedAt}, 0 from ${table}
          where true -- SQLite needs a WHERE before ON CONFLICT in INSERT … SELECT
          on conflict do nothing`,
    );
  }
}
