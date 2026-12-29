import { SYNCED_COLUMNS_FINGERPRINT } from '@avchetan/db';
import {
  type ClientStore,
  type OutboxPosition,
  outboxKey,
  type RemoteChange,
  type SetAsideRow,
  type SyncedTableName,
} from '@avchetan/db/sqlite';
import { createLogger, newId } from '@avchetan/shared';
import type { createApiClient } from './api-client';
import type { PullProgress } from './engine';
import { isSyncedTable, MAX_PUSH_CHANGES, type PullResponse, SYNCED_ROW_SCHEMAS } from './protocol';

type ApiClient = ReturnType<typeof createApiClient>;

const log = createLogger('sync');

/** Where a batch is cut, well under what the hub refuses (`MAX_PUSH_BYTES`): icons are up to 11 KB. */
const PUSH_BATCH_BYTES = 1024 * 1024;

/** Lets the screen draw and its own reads run between two pulled pages. */
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A pulled row as this app reads it, or null when it can't (ADR-0032). */
export function readRow({ table, row }: { table: string; row: unknown }): RemoteChange | null {
  const parsed = SYNCED_ROW_SCHEMAS[table]?.safeParse(row);
  return parsed?.success ? ({ table, row: parsed.data } as RemoteChange) : null;
}

/**
 * Splits a pulled page into rows to apply and rows to set aside. A row this app can't read (a
 * bad ID or timestamp, or a field a newer app sends in a shape this one doesn't know) no longer
 * fails the whole page: it is kept aside and tried again on every sync.
 */
function readPage(changes: readonly { table: string; row: unknown; seq: number }[]) {
  const known: RemoteChange[] = [];
  const unreadable: SetAsideRow[] = [];
  for (const change of changes) {
    // A newer server may have tables this app doesn't know yet.
    if (!isSyncedTable(change.table)) continue;
    const read = readRow(change);
    if (read) {
      known.push(read);
      continue;
    }
    const id = (change.row as { id?: unknown } | null)?.id;
    unreadable.push({
      table: change.table,
      id: typeof id === 'string' && id.length <= 64 ? id : `seq:${change.seq}`,
      row: change.row,
    });
  }
  return { known, unreadable };
}

/** The first changes that fit one push by size, always at least one; the rest go in the next. */
function firstBySize<T>(changes: readonly T[]): T[] {
  const encoder = new TextEncoder();
  let bytes = 0;
  const end = changes.findIndex((change, index) => {
    bytes += encoder.encode(JSON.stringify(change)).length;
    return index > 0 && bytes > PUSH_BATCH_BYTES;
  });
  return end === -1 ? [...changes] : changes.slice(0, end);
}

/** Sends the outbox in batches; says whether the hub found this device's clock too far off. */
export async function pushOutbox(
  store: ClientStore,
  api: ApiClient,
  batchSize: number | undefined,
): Promise<{ clockSkew: boolean }> {
  let clockSkew = false;
  const startedMs = Date.now();
  let sent = 0;
  let refused = 0;
  // One walk through the outbox: a refused row is sent once per sync, not once per batch, so
  // a long backlog can't use up its tries in one go.
  let after: OutboxPosition | undefined;
  while (true) {
    const listed = await store.sync.listOutbox(batchSize ?? MAX_PUSH_CHANGES, after);
    if (listed.length === 0) break;
    const rows = await store.sync.readOutboxRows(listed);
    const changes = firstBySize(
      listed.map(({ tableName, recordId }) => ({
        table: tableName,
        row: rows.get(outboxKey(tableName, recordId)),
      })),
    );
    const entries = listed.slice(0, changes.length);
    after = entries.at(-1);
    const { acked, rejected } = await api.push({ batchId: newId(), changes });

    const ackedKeys = new Map(acked.map((ack) => [`${ack.table}:${ack.id}`, ack]));
    const at = store.clock.now();
    await store.sync.ackOutbox(
      entries.flatMap((entry, index) => {
        const ack = ackedKeys.get(`${entry.tableName}:${entry.recordId}`);
        if (!ack) return [];
        const row = changes[index]?.row;
        // Lost to another device's edit: a hand edit is kept, to be shown (ADR-0034).
        return ack.lost && row ? [{ ...entry, lost: { row, byUser: entry.byUser, at } }] : [entry];
      }),
    );
    await store.sync.rejectOutbox(
      rejected.map(({ table, id, code }) => ({
        tableName: table as SyncedTableName,
        recordId: id,
        code,
      })),
    );
    sent += entries.length;
    refused += rejected.length;
    clockSkew ||= rejected.some(({ code }) => code === 'clock_skew');
  }
  log.debug('pushed', { rows: sent, refused, durationMs: Date.now() - startedMs });
  await store.sync.setState('last_push_at', store.clock.now());
  return { clockSkew };
}

/** Whether the hub purged deletions this device never heard of; it then pulls everything again. */
async function missedPurge(
  store: ClientStore,
  { purgedThrough }: PullResponse,
  held: number,
): Promise<boolean> {
  if (!purgedThrough || !(await store.sync.noticePurge(purgedThrough, held))) return false;
  log.info('missed purged deletions, pulling everything again');
  return true;
}

/** After the last page: what the hub no longer has goes here too (ADR-0043), then it is noted. */
async function finishPull(
  store: ClientStore,
  pull: { refill: boolean; purgedBefore: string | undefined; rows: number; startedMs: number },
): Promise<void> {
  if (pull.refill) {
    // Before the pull of everything counts as done, so an app closed here still does it.
    const dropped = await store.sync.dropUnconfirmed();
    if (dropped > 0) log.info('dropped screen time deleted elsewhere', { rows: dropped });
    await store.sync.setState('pulled_columns', SYNCED_COLUMNS_FINGERPRINT);
    await store.sync.setState('refill_cursor', '');
  }
  if (pull.purgedBefore) {
    const purged = await store.sync.dropPurged(pull.purgedBefore);
    if (purged > 0) log.info('purged deleted screen time', { rows: purged });
  }
  const fields = { rows: pull.rows, durationMs: Date.now() - pull.startedMs };
  if (pull.refill) log.info('pulled everything', fields);
  else log.debug('pulled', fields);
  await store.sync.setState('last_pull_at', store.clock.now());
}

/**
 * Where a pull starts, and `held`: the cursor up to which this device has everything.
 *
 * After an update that added synced columns, pull everything once and take rows of the same
 * version too: an older app dropped the new columns when it pulled them. A new device, and one
 * that missed purged deletions, pull everything this way too. Each resumes where it was
 * interrupted (a lost connection, the app closed, the hub's rate limit): starting over each time,
 * a long history never finished downloading.
 */
async function startOfPull(
  store: ClientStore,
): Promise<{ refill: boolean; held: number; from: number }> {
  const held = Number((await store.sync.getState('pull_cursor')) || 0);
  if ((await store.sync.getState('pulled_columns')) === SYNCED_COLUMNS_FINGERPRINT) {
    return { refill: false, held, from: held };
  }
  const from = Number((await store.sync.getState('refill_cursor')) || 0);
  log.info('pulling everything', { from });
  return { refill: true, held, from };
}

/** Pulls every page since the cursor, or everything once after an update that added columns. */
export async function pullChanges(
  store: ClientStore,
  api: ApiClient,
  options: {
    pageSize?: number | undefined;
    onPullProgress?: ((progress: PullProgress | null) => void) | undefined;
  },
): Promise<void> {
  const { refill, held, from } = await startOfPull(store);
  let cursor = from;
  let purgedBefore: string | undefined;
  let done = 0;
  let setAside = 0;
  let reporting = false;
  const startedMs = Date.now();
  try {
    while (true) {
      const page = await api.pull(cursor, options.pageSize);
      const { changes, nextCursor, hasMore, remaining } = page;
      // Only the first answer tells: later the hub may purge what this pull has taken since.
      if (purgedBefore === undefined && (await missedPurge(store, page, held))) {
        return pullChanges(store, api, options);
      }
      purgedBefore = page.purgedBefore ?? '';
      const { known, unreadable } = readPage(changes);
      await store.sync.applyPage(known, nextCursor, { refill, setAside: unreadable });
      setAside += unreadable.length;
      cursor = nextCursor;
      done += changes.length;
      if (!hasMore) break;
      if (remaining !== undefined) {
        reporting = true;
        options.onPullProgress?.({ done, total: done + remaining });
      }
      await yieldToUi();
    }
  } finally {
    if (reporting) options.onPullProgress?.(null);
  }
  if (setAside > 0) log.warn('set aside rows it could not read', { rows: setAside });
  await finishPull(store, { refill, purgedBefore, rows: done, startedMs });
}
