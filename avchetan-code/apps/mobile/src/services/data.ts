import {
  BACKUPS_KEPT,
  backUpWithFolder,
  backupFileName,
  type ClientStore,
  exportFiles,
  exportFolderName,
  saveBackupFolder,
  startDailyBackups,
} from '@avchetan/db/sqlite';
import { type Cancel, localDate, systemTimeZone, ValidationError } from '@avchetan/shared';
import { loadRecoveryKey, type RecoveryKey } from '@avchetan/sync';
import type { Platform } from '../platform';
import type { BackupList } from '../platform/data-files';

type DataDeps = { store: ClientStore; platform: Platform };

const today = ({ store }: DataDeps) => localDate(store.clock.now(), systemTimeZone());

/**
 * The key backups are encrypted to. Without one (a phone waiting to pair, or whose hub has a key
 * it wasn't given) no backup is made, never a plain one: Your data says why.
 */
async function backupKey({ platform }: DataDeps): Promise<RecoveryKey> {
  const key = await loadRecoveryKey(platform.secrets);
  if (!key) {
    throw new ValidationError('backup_needs_recovery_key', 'Backups wait for your recovery key');
  }
  return key;
}

/** One backup, also copied to the folder picked in Your data, if any. */
async function createBackup(deps: DataDeps, name: string, replace: boolean): Promise<BackupList> {
  const key = await backupKey(deps);
  return backUpWithFolder(deps.store, (folder) =>
    deps.platform.files.createBackup(name, BACKUPS_KEPT, key, replace, folder),
  );
}

/** Daily database copies while the app is open (Android pauses the timer off screen). */
export function startBackups(deps: DataDeps): Cancel {
  return startDailyBackups({
    scheduler: deps.platform.scheduler,
    today: () => today(deps),
    backup: (name) => createBackup(deps, name, false),
  });
}

/** "Back up now": replaces today's copy with a fresh one. */
export function backUpNow(deps: DataDeps): Promise<BackupList> {
  return createBackup(deps, backupFileName(today(deps)), true);
}

/**
 * "Also save backups to…": asks for a folder (outside the app, so the copies outlive an
 * uninstall), keeps it, and copies today's backup there now. Null when the picker is closed.
 */
export async function pickBackupFolder(deps: DataDeps): Promise<BackupList | null> {
  const folder = await deps.platform.files.pickBackupFolder();
  if (!folder) return null;
  await saveBackupFolder(deps.store, folder);
  return createBackup(deps, backupFileName(today(deps)), false);
}

/** Stops saving backups to the folder; the copies already there stay. */
export function stopBackupFolder({ store }: DataDeps): Promise<void> {
  return saveBackupFolder(store, null);
}

/** Writes JSON + CSV into a new dated folder the person picks; null when they cancel. */
export async function exportEverything({ store, platform }: DataDeps): Promise<string | null> {
  const data = await store.exportData();
  const folderName = exportFolderName(data.exportedAt, systemTimeZone());
  return platform.files.writeExport(folderName, exportFiles(data));
}
