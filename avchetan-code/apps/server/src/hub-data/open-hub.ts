import { createLogger, toAppError, ValidationError } from '@avchetan/shared';
import type { RecoveryKey } from '@avchetan/sync';
import { type PgliteDatabase, pgliteDatabase } from '../db/client';
import type { Disk } from '../db/encrypted/disk';
import { checkDataFolder } from '../db/encrypted/encrypted-filesystem';
import { createPglite } from '../db/pglite';
import {
  canKeepKey,
  type DataKeySource,
  loadDataKey,
  loadOrMakeDataKey,
  saveDataKey,
  sealDataKey,
  unsealDataKey,
} from './data-key';
import { checkSpace, encryptHubFolder, type SwitchStep } from './encrypt-folder';
import { fingerprint } from './fingerprint';
import { hubFolderState, hubPaths, tidyHubFolder } from './folder';

const log = createLogger('hub-data');

export type OpenHubOptions = {
  dataDir: string;
  keySource: DataKeySource;
  now: () => string;
  /** Opens the data when the hub's own copy of the key is lost. */
  recoveryKeys?: RecoveryKey[];
  /** Makes and checks today's encrypted snapshot, before the switch. */
  snapshot: (dump: () => Promise<Blob>, recipient: string) => Promise<void>;
  /** For tests. */
  reached?: (step: SwitchStep) => void;
  freeBytes?: () => Promise<number>;
  disk?: Disk;
};

export type HubDatabase = {
  database: PgliteDatabase;
  /** Why the data is still readable, or null when it is encrypted. */
  readable: 'no_key_setting' | 'no_recovery_key' | 'failed' | null;
  /** The recovery key was set or replaced: writes the sealed copy of the data key for it. */
  recoveryKeyChanged: (recipient: string) => Promise<void>;
};

/**
 * Opens a hub's own database. A readable one is encrypted first when the hub can keep a key and a
 * recovery key exists (hub-encryption.md §2). A switch that fails leaves the hub on its readable
 * data, unless it had already switched, and the next start tries again.
 */
export async function openHub(options: OpenHubOptions): Promise<HubDatabase> {
  const { dataDir, keySource } = options;
  await tidyHubFolder(dataDir);
  if (hubFolderState(dataDir) === 'encrypted') return openEncrypted(options);

  const database = await openReadable(options);
  const stay = (readable: HubDatabase['readable'], open = database): HubDatabase => ({
    database: open,
    readable,
    recoveryKeyChanged: async () => {},
  });
  if (!canKeepKey(keySource)) return stay('no_key_setting');
  const recipient = await readRecipient(database);
  if (!recipient) {
    log.info('hub data stays readable until a recovery key is made');
    return stay('no_recovery_key');
  }
  try {
    await switchToEncrypted(options, database, recipient);
  } catch (error) {
    const { code } = toAppError(error);
    await database.close().catch(() => log.debug('already closed'));
    // The switch's own codes say what to do; any other is only its cause.
    const shown = code.startsWith('hub_') ? code : 'hub_encrypt_failed';
    await tidyHubFolder(dataDir);
    if (hubFolderState(dataDir) === 'encrypted') {
      log.warn('hub data encrypted, after a problem', { cause: code });
      return openEncrypted(options);
    }
    log.error('hub data not encrypted', { code: shown, cause: code });
    return stay('failed', await openReadable(options));
  }
  return openEncrypted(options);
}

async function openReadable({ dataDir, now }: OpenHubOptions): Promise<PgliteDatabase> {
  const database = pgliteDatabase(await createPglite({ folder: dataDir }));
  await database.migrate(now);
  return database;
}

async function readRecipient({ client }: PgliteDatabase): Promise<string | null> {
  const { rows } = await client.query<{ recipient: string | null }>(
    'select recovery_recipient as recipient from server_meta limit 1',
  );
  return rows[0]?.recipient ?? null;
}

async function switchToEncrypted(
  options: OpenHubOptions,
  database: PgliteDatabase,
  recipient: string,
): Promise<void> {
  const { dataDir, keySource, reached, freeBytes, disk } = options;
  const started = performance.now();
  await checkSpace(dataDir, freeBytes);
  await options.snapshot(database.dump, recipient);
  // Both copies of the key are kept before anything needs them.
  const key = await loadOrMakeDataKey(keySource);
  await sealDataKey(dataDir, key, recipient, { always: true });
  const before = await fingerprint(database.client);
  await database.close();
  await encryptHubFolder({ dataDir, key, before, reached, disk });
  log.info('hub data encrypted', {
    tables: Object.keys(before).length,
    durationMs: Math.round(performance.now() - started),
  });
}

/** The hub's own key, or the one a recovery key opens, checked against the files. */
async function keyFor(options: OpenHubOptions): Promise<Buffer> {
  const { dataDir, keySource, recoveryKeys = [] } = options;
  const { encrypted } = hubPaths(dataDir);
  const known = await loadDataKey(keySource);
  if (known && checkDataFolder(encrypted, known) !== 'wrong_key') return known;
  const key = await unsealDataKey(dataDir, recoveryKeys);
  if (checkDataFolder(encrypted, key) === 'wrong_key') {
    throw new ValidationError('hub_data_needs_recovery_key', 'That key is another hub’s');
  }
  await saveDataKey(keySource, key);
  log.info('data key opened with the recovery key');
  return key;
}

async function openEncrypted(options: OpenHubOptions): Promise<HubDatabase> {
  const { dataDir, now } = options;
  const key = await keyFor(options);
  const database = pgliteDatabase(await createPglite({ folder: hubPaths(dataDir).encrypted, key }));
  await database.migrate(now);
  const recoveryKeyChanged = async (recipient: string) => {
    try {
      await sealDataKey(dataDir, key, recipient);
    } catch (error) {
      // The next start writes it.
      log.error('data key copy not written', { code: toAppError(error).code });
    }
  };
  const recipient = await readRecipient(database);
  if (recipient) await recoveryKeyChanged(recipient);
  return { database, readable: null, recoveryKeyChanged };
}
