import {
  type BackupFolder,
  type BackupFolderProblem,
  backupsToPrune,
  type ExportFile,
} from '@avchetan/db/sqlite';
import { AppError, createLogger, errorFields, NativeError } from '@avchetan/shared';
import {
  decryptBackup,
  encryptBackup,
  type RecoveryKey,
  recoveryRecipientOf,
} from '@avchetan/sync';
import { Directory, File } from 'expo-file-system';
import { defaultDatabaseDirectory, openDatabaseAsync } from 'expo-sqlite';
import { folderName } from './folder-name';

export type BackupList = {
  folder: string;
  files: { name: string; sizeBytes: number }[];
  /** Why the copy to the chosen folder didn't happen; null when it did or none is chosen. */
  folderProblem: BackupFolderProblem | null;
};

/**
 * A new backup: encrypted to the recovery key (security spec §10) and tagged with the device
 * that made it (`avchetan-phone-ab12-2026-12-06.db.age`, Day 16).
 */
const BACKUP_NAME = /^avchetan-[a-z]+-[0-9a-f]{4}-\d{4}-\d{2}-\d{2}\.db\.age$/;
/** Any backup: a new one, or a date-only one from before (plain before v0.6.0). */
const LISTED_NAME = /^avchetan-(?:[a-z]+-[0-9a-f]{4}-)?\d{4}-\d{2}-\d{2}\.db(\.age)?$/;
/** Plain copies a backup makes for a moment, with SQLite's side files. */
const PLAIN_LEFTOVER = /\.(plain|check)\.partial(-journal|-wal|-shm)?$/;

const log = createLogger('backup');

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
    } catch (error) {
      // Reported below as a failed check; the log says why (the code, never the message).
      log.warn('backup did not open', errorFields(error));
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

/**
 * The plain copies a killed app left behind (any day's): `writeCheckedBackup` removes its own,
 * but not when Android kills the app midway (Day 16 security review).
 */
function removePlainLeftovers(dir: Directory): void {
  for (const entry of dir.list()) {
    if (entry instanceof File && PLAIN_LEFTOVER.test(entry.name)) entry.delete();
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
  return { folder: backupsPath(), files, folderProblem: null };
}

/**
 * Copies `name` from the app's backups to the folder picked in Your data (security spec §11)
 * unless it is there already (or `replace`), then keeps the newest `keep` encrypted backups
 * there. Only encrypted backups are written or removed; nothing else in the folder is touched.
 * The folder's permission was kept when it was picked; a folder that's gone (or whose permission
 * Android dropped) is `backup_folder_missing`.
 */
async function copyToFolder(
  backups: Directory,
  location: string,
  name: string,
  keep: number,
  replace: boolean,
): Promise<BackupFolderProblem | null> {
  let folder: Directory;
  let copies: File[];
  try {
    folder = new Directory(location);
    if (!folder.exists) return 'backup_folder_missing';
    copies = folder
      .list()
      .filter((entry): entry is File => entry instanceof File && LISTED_NAME.test(entry.name));
  } catch {
    // Unplugged, deleted, or the permission is gone: the same fix (pick it again).
    return 'backup_folder_missing';
  }
  try {
    const source = new File(backups, name);
    if (!source.exists) return null;
    const existing = copies.find((file) => file.name === name);
    if (replace || !existing) {
      const bytes = await source.bytes();
      existing?.delete();
      // Written whole, then listed: Android's document folders have no rename to make it appear.
      folder.createFile(name, 'application/octet-stream').write(bytes);
    }
    // Only this phone's own copies (and date-only ones from before), never a file dated ahead.
    const files = folder
      .list()
      .filter((entry): entry is File => entry instanceof File && LISTED_NAME.test(entry.name));
    const prune = new Set(
      backupsToPrune(
        files.map((file) => file.name),
        name,
        keep,
        true,
      ),
    );
    for (const old of files) if (prune.has(old.name)) old.delete();
    return null;
  } catch {
    // A full drive or a folder that went away mid-copy, reported in Your data.
    return 'backup_folder_failed';
  }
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
  copyTo: BackupFolder | null,
): Promise<BackupList> {
  if (!BACKUP_NAME.test(name) || keep < 1) {
    throw new NativeError('backup_invalid', 'Invalid backup name');
  }
  try {
    const dir = new Directory(asUri(backupsPath()));
    dir.create({ intermediates: true, idempotent: true });
    removePlainLeftovers(dir);
    if (replace || !new File(dir, name).exists) {
      await writeCheckedBackup(databaseName, dir, name, key);
    }
    for (const old of backupsToPrune(
      listBackups().files.map((file) => file.name),
      name,
      keep,
    )) {
      new File(dir, old).delete();
    }
    const list = listBackups();
    const folderProblem = copyTo
      ? await copyToFolder(dir, copyTo.location, name, keep, replace)
      : null;
    return { ...list, folderProblem };
  } catch (error) {
    if (error instanceof AppError && error.code === 'backup_check_failed') throw error;
    return wrap('backup_failed', 'Could not back up the database')(error);
  }
}

/**
 * Asks which folder backups are also saved to (Android's folder picker, which keeps the app's
 * permission across restarts). Null when the picker is closed.
 */
async function pickBackupFolder(): Promise<BackupFolder | null> {
  try {
    const picked = await Directory.pickDirectoryAsync();
    return { location: picked.uri, name: folderName(picked.uri) };
  } catch {
    // The picker rejects when it is closed without choosing a folder.
    return null;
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
 * Asks where to save, then writes the encrypted export (one locked ZIP, security spec §12)
 * there. Returns the file's name, or null when the person cancels the picker.
 */
async function writeExportZip(name: string, zip: Uint8Array): Promise<string | null> {
  if (!/^avchetan-export-[\d-]+\.zip$/.test(name)) {
    throw new NativeError('export_invalid', 'Invalid export file name');
  }
  let parent: Directory;
  try {
    parent = await Directory.pickDirectoryAsync();
  } catch {
    // The picker rejects when it is closed without choosing a folder.
    return null;
  }
  try {
    const file = parent.createFile(name, 'application/zip');
    file.write(zip);
    return file.name;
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
    createBackup: (
      name: string,
      keep: number,
      key: RecoveryKey,
      replace: boolean,
      copyTo: BackupFolder | null,
    ) => createBackup(databaseName, name, keep, replace, key, copyTo),
    pickBackupFolder,
    writeExport,
    writeExportZip,
    saveRecoveryKey,
  };
}

export type DataFiles = ReturnType<typeof createDataFiles>;
