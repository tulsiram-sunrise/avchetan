import type { ExportFile } from '@avchetan/db/sqlite';
import { AppError, NativeError } from '@avchetan/shared';
import {
  decryptBackup,
  encryptBackup,
  type RecoveryKey,
  recoveryRecipientOf,
} from '@avchetan/sync';
import { Directory, File } from 'expo-file-system';
import { defaultDatabaseDirectory, openDatabaseAsync } from 'expo-sqlite';

export type BackupList = { folder: string; files: { name: string; sizeBytes: number }[] };

/** From v0.6.0 every new backup is encrypted to the recovery key (security spec §10). */
const BACKUP_NAME = /^avchetan-\d{4}-\d{2}-\d{2}\.db\.age$/;
/** A new backup, or a plain one made before v0.6.0, still listed and pruned in the normal way. */
const LISTED_NAME = /^avchetan-\d{4}-\d{2}-\d{2}\.db(\.age)?$/;

const backupsPath = (): string => `${defaultDatabaseDirectory}/backups`;
const asUri = (path: string) => `file://${path}`;

function wrap(code: string, message: string) {
  return (cause: unknown): never => {
    throw new NativeError(code, message, { cause });
  };
}

function removeIfPresent(file: File): void {
  if (file.exists) file.delete();
}

/** The integrity check and the number of entries of a copy in the backups folder; null if bad. */
async function checkedEntryCount(fileName: string): Promise<number | null> {
  const db = await openDatabaseAsync(fileName, { useNewConnection: true }, backupsPath());
  try {
    const check = await db.getFirstAsync<{ quick_check: string }>('PRAGMA quick_check');
    if (check?.quick_check !== 'ok') return null;
    const row = await db.getFirstAsync<{ entries: number }>(
      'SELECT count(*) AS entries FROM raw_logs',
    );
    return row?.entries ?? null;
  } catch {
    // A copy that can't be read is a failed check, reported by the caller.
    return null;
  } finally {
    await db.closeAsync();
  }
}

/**
 * One backup: `VACUUM INTO` on a second connection (the app's own and its transactions are
 * untouched), encrypted to the key's public half, then **checked by opening it** (decrypted,
 * integrity-checked, entries counted) before the move makes it appear whole. The plain copies
 * live only for those steps. A copy that fails the check is kept aside as `<name>.failed`, and
 * the older backups stay (security spec §10).
 */
async function writeCheckedBackup(
  databaseName: string,
  dir: Directory,
  name: string,
  key: RecoveryKey,
): Promise<void> {
  const plainName = `${name}.plain.partial`;
  const checkName = `${name}.check.partial`;
  const plain = new File(dir, plainName);
  const check = new File(dir, checkName);
  const partial = new File(dir, `${name}.partial`);
  for (const file of [plain, check, partial]) removeIfPresent(file);
  try {
    const source = await openDatabaseAsync(databaseName, { useNewConnection: true });
    try {
      await source.runAsync('VACUUM INTO ?', [`${backupsPath()}/${plainName}`]);
    } finally {
      await source.closeAsync();
    }
    const entries = await checkedEntryCount(plainName);
    if (entries === null) throw new Error('the copy failed its integrity check');
    const backup = await encryptBackup(await plain.bytes(), recoveryRecipientOf(key));
    plain.delete();
    await partial.write(backup.file);

    let opened = false;
    try {
      await check.write(await decryptBackup(await partial.bytes(), [key]));
      opened = (await checkedEntryCount(checkName)) === entries;
    } catch {
      // Reported below as a failed check.
    }
    if (!opened) {
      const failed = new File(dir, `${name}.failed`);
      removeIfPresent(failed);
      partial.move(failed);
      throw new NativeError(
        'backup_check_failed',
        'A new backup didn’t open correctly, so the earlier ones were kept',
      );
    }
    const target = new File(dir, name);
    removeIfPresent(target);
    partial.move(target);
  } finally {
    removeIfPresent(plain);
    removeIfPresent(check);
  }
}

function listBackups(): BackupList {
  const dir = new Directory(asUri(backupsPath()));
  const files = dir.exists
    ? dir
        .list()
        .filter((entry): entry is File => entry instanceof File && LISTED_NAME.test(entry.name))
        .map((file) => ({ name: file.name, sizeBytes: file.size }))
        .sort((a, b) => b.name.localeCompare(a.name))
    : [];
  return { folder: backupsPath(), files };
}

/**
 * Copies the database (in the app's private storage, which Android doesn't back up) to
 * `name`, encrypted to the recovery `key`, unless it exists and `replace` is false, then keeps
 * the newest `keep`.
 */
async function createBackup(
  databaseName: string,
  name: string,
  keep: number,
  replace: boolean,
  key: RecoveryKey,
): Promise<BackupList> {
  if (!BACKUP_NAME.test(name) || keep < 1) {
    throw new NativeError('backup_invalid', 'Invalid backup name');
  }
  try {
    const dir = new Directory(asUri(backupsPath()));
    dir.create({ intermediates: true, idempotent: true });
    if (replace || !new File(dir, name).exists) {
      await writeCheckedBackup(databaseName, dir, name, key);
    }
    const list = listBackups();
    for (const old of list.files.slice(keep)) new File(dir, old.name).delete();
    return { ...list, files: list.files.slice(0, keep) };
  } catch (error) {
    if (error instanceof AppError && error.code === 'backup_check_failed') throw error;
    return wrap('backup_failed', 'Could not back up the database')(error);
  }
}

/**
 * Asks where to save (Android's folder picker; Downloads works), then writes the files into a
 * new folder there. Returns that folder's name, or null when the person cancels the picker.
 */
async function writeExport(folder: string, files: readonly ExportFile[]): Promise<string | null> {
  let parent: Directory;
  try {
    parent = await Directory.pickDirectoryAsync();
  } catch {
    // The picker rejects when it is closed without choosing a folder.
    return null;
  }
  try {
    const dir = parent.createDirectory(folder);
    for (const file of files) {
      const type = file.name.endsWith('.json') ? 'application/json' : 'text/csv';
      dir.createFile(file.name, type).write(file.content);
    }
    return folder;
  } catch (error) {
    return wrap('export_failed', 'Could not save the export')(error);
  }
}

/**
 * Saves the recovery key file (ADR-0036) in a folder the person picks. Returns the file's name,
 * or null when the picker is closed. Only a recovery key file is written.
 */
async function saveRecoveryKey(text: string): Promise<string | null> {
  const isKeyFile = text.split('\n').some((line) => line.startsWith('AGE-SECRET-KEY-PQ-1'));
  if (!isKeyFile || text.length > 4096) {
    throw new NativeError('save_failed', 'Not a recovery key file');
  }
  let parent: Directory;
  try {
    parent = await Directory.pickDirectoryAsync();
  } catch {
    // The picker rejects when it is closed without choosing a folder.
    return null;
  }
  try {
    const name = 'Avchetan recovery key.txt';
    parent.createFile(name, 'text/plain').write(text);
    return name;
  } catch (error) {
    return wrap('save_failed', 'Could not save the file there')(error);
  }
}

export function createDataFiles(databaseName: string) {
  return {
    listBackups: async () => listBackups(),
    createBackup: (name: string, keep: number, key: RecoveryKey, replace = false) =>
      createBackup(databaseName, name, keep, replace, key),
    writeExport,
    saveRecoveryKey,
  };
}

export type DataFiles = ReturnType<typeof createDataFiles>;
