import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { type ClientStore, openClientStore } from '@avchetan/db/sqlite';
import { createLogger, toAppError } from '@avchetan/shared';
import { serverDeviceIdOf } from '../device-keys';
import { type DeviceDatabase, openFileSqlite, openMemorySqlite } from './node-sqlite';
import { readSealed, release, saveSealed } from './sealed-copy';

const log = createLogger('server-device');

/** A crash costs only pulling again what came since the last save, so saves are few: each writes the whole copy. */
const SAVE_EVERY_MS = 60 * 60 * 1000;
/** So many changes since the last save, as after the first pull, are worth saving at once. */
const SAVE_AFTER_CHANGES = 5_000;

export type DeviceCopyOptions = {
  serverId: string;
  /** The hub's data epoch (ADR-0025): a copy kept from another epoch is started again. */
  dataEpoch?: string | undefined;
  /**
   * Where the device keeps its copy across starts (`SERVER_DEVICE_FILE`, v0.7.0); without
   * it, the copy lives in memory and is pulled again at every start.
   */
  file?: string | undefined;
  /**
   * Set when the hub's own data is encrypted (v0.11.1): the copy then lives in memory and is
   * saved encrypted with this key beside `file`, and nothing readable is written.
   */
  copyKey?: Uint8Array | undefined;
  /** Injectable for tests. */
  wallClock?: (() => number) | undefined;
};

export type DeviceCopy = {
  store: ClientStore;
  /** After each sync: saves the copy when enough has changed. */
  synced: () => void;
  /** Saves it if it changed, then closes it. */
  close: () => Promise<void>;
};

const SQLITE_SUFFIXES = ['', '-wal', '-shm'];
const BROKEN_SUFFIX = '.broken';
export const sealedCopyPath = (file: string) => `${file}.encrypted`;

function removeDatabaseFiles(file: string) {
  for (const suffix of SQLITE_SUFFIXES) rmSync(file + suffix, { force: true });
}

/**
 * Deletes the readable copy of a hub whose data is encrypted now, and one set aside earlier. Run
 * at each start, also when the hub runs no device of its own any more.
 */
export function removeReadableCopy(file: string): void {
  try {
    removeDatabaseFiles(file);
    removeDatabaseFiles(file + BROKEN_SUFFIX);
  } catch (error) {
    // Another program holds it: the next start tries again.
    log.warn('readable copy not deleted yet', { code: toAppError(error).code });
  }
}

/** Opens the copy's file, or sets an unreadable one aside (`.broken`) and starts a new one. */
function openFileOrSetAside(file: string): DeviceDatabase {
  try {
    return openFileSqlite(file);
  } catch (error) {
    // Only the error's name: the file holds entries (non-negotiable rule 11).
    log.warn('copy unreadable, set aside and pulled again', { error: (error as Error).name });
    removeDatabaseFiles(file + BROKEN_SUFFIX);
    for (const suffix of SQLITE_SUFFIXES) {
      if (existsSync(file + suffix)) renameSync(file + suffix, file + BROKEN_SUFFIX + suffix);
    }
    return openFileSqlite(file);
  }
}

async function openSealed(path: string, key: Uint8Array) {
  try {
    const kept = await readSealed(path, key);
    const database = openMemorySqlite(kept);
    if (kept) release(kept);
    return database;
  } catch (error) {
    // Damaged, or another key's. Nothing is lost: the hub has every row.
    log.warn('saved copy unreadable, pulled again', { error: (error as Error).name });
    return openMemorySqlite();
  }
}

function openStore(database: DeviceDatabase, { serverId, wallClock }: DeviceCopyOptions) {
  return openClientStore({
    executor: database.executor,
    deviceId: serverDeviceIdOf(serverId),
    ...(wallClock ? { wallClock } : {}),
  });
}

/**
 * A copy from another server, or from before the hub's data was restored or moved in (a new data
 * epoch), may hold rows the hub no longer has; the engine would push them all back (ADR-0025).
 */
async function isStale(store: ClientStore, { serverId, dataEpoch }: DeviceCopyOptions) {
  const keptServer = await store.sync.getState('server_id');
  const keptEpoch = await store.sync.getState('data_epoch');
  return (
    (!!keptServer && keptServer !== serverId) ||
    (!!keptEpoch && !!dataEpoch && keptEpoch !== dataEpoch)
  );
}

/** Opens what was kept, or starts again with `fresh` when that is stale. */
async function openKept<Database extends DeviceDatabase>(
  options: DeviceCopyOptions,
  kept: Database,
  fresh: () => Database,
) {
  const store = await openStore(kept, options);
  if (!(await isStale(store, options))) {
    log.info('copy opened', {
      kept: !!(await store.sync.getState('server_id')),
      encrypted: !!options.copyKey,
    });
    return { store, database: kept };
  }
  log.info('hub data changed, copy started again');
  kept.close();
  const database = fresh();
  return { store: await openStore(database, options), database };
}

/**
 * How far the copy has pulled. After an update that adds columns it pulls everything again and ends
 * at the same cursor, so the columns count too. The next pull brings back whatever came after,
 * this device's own rows included.
 */
async function pulledTo(store: ClientStore) {
  const cursor = Number((await store.sync.getState('pull_cursor')) || 0);
  return { cursor, columns: (await store.sync.getState('pulled_columns')) || '' };
}

async function openEncryptedCopy(
  options: DeviceCopyOptions,
  file: string,
  key: Uint8Array,
): Promise<DeviceCopy> {
  const path = sealedCopyPath(file);
  const now = options.wallClock ?? Date.now;
  const { store, database } = await openKept(options, await openSealed(path, key), () =>
    openMemorySqlite(),
  );
  let saved = await pulledTo(store);
  let savedAt = now();
  let saving: Promise<void> | null = null;
  let closing = false;

  async function save(): Promise<void> {
    const started = performance.now();
    savedAt = now();
    try {
      // Between transactions, which the store runs one at a time: never half of a change.
      const { bytes, pulled } = await store.write(async () => ({
        pulled: await pulledTo(store),
        bytes: database.bytes(),
      }));
      const size = bytes.length;
      await saveSealed(path, key, bytes).finally(() => release(bytes));
      saved = pulled;
      const durationMs = Math.round(performance.now() - started);
      log.debug('copy saved', { bytes: size, durationMs });
    } catch (error) {
      // The file from before stays, and the next start pulls the rest.
      log.warn('copy not saved', { code: toAppError(error).code });
    }
  }

  async function saveIfDue(): Promise<void> {
    const { cursor, columns } = await pulledTo(store);
    const changes = Math.abs(cursor - saved.cursor);
    const due = now() - savedAt >= SAVE_EVERY_MS;
    if (columns !== saved.columns || changes >= SAVE_AFTER_CHANGES || (changes > 0 && due)) {
      await save();
    }
  }

  /** Whether stopping now without a save would cost more than an ordinary pull. */
  async function hasUnsaved(): Promise<boolean> {
    const { cursor, columns } = await pulledTo(store);
    if (cursor !== saved.cursor || columns !== saved.columns) return true;
    return (await store.sync.listOutbox(1)).length > 0;
  }

  return {
    store,
    synced() {
      if (closing) return;
      saving ??= saveIfDue()
        .catch((error) => log.warn('copy not checked', { code: toAppError(error).code }))
        .finally(() => {
          saving = null;
        });
    },
    async close() {
      closing = true;
      await saving;
      if (await hasUnsaved()) await save();
      database.close();
    },
  };
}

/** The device's copy of the entries: in memory only, in a readable file, or saved encrypted. */
export async function openDeviceCopy(options: DeviceCopyOptions): Promise<DeviceCopy> {
  const { file, copyKey } = options;
  if (!file) {
    const store = await openStore(openMemorySqlite(), options);
    return { store, synced: () => {}, close: async () => {} };
  }
  mkdirSync(dirname(file), { recursive: true });
  if (copyKey) return openEncryptedCopy(options, file, copyKey);
  // Left by a hub that was encrypted before a readable snapshot was restored.
  rmSync(sealedCopyPath(file), { force: true });

  const { store, database } = await openKept(options, openFileOrSetAside(file), () => {
    removeDatabaseFiles(file);
    return openFileSqlite(file);
  });
  return { store, synced: () => {}, close: async () => database.close() };
}
