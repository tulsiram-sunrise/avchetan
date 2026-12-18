import {
  BACKUPS_KEPT,
  backUpWithFolder,
  backupFileName,
  backupTag,
  type ClientStore,
  type ExportKind,
  exportFiles,
  exportFolderName,
  saveBackupFolder,
  startDailyBackups,
} from '@avchetan/db/sqlite';
import { type Cancel, localDate, ValidationError } from '@avchetan/shared';
import { loadRecoveryKey, type RecoveryKey } from '@avchetan/sync';
import type { Platform } from '../platform';
import type { BackupList } from '../platform/data-files';
import { lockedExportZip } from './export-zip';
import { appTimeZone } from './time-zone';

type DataDeps = { store: ClientStore; platform: Platform };

const today = ({ store }: DataDeps) => localDate(store.clock.now(), appTimeZone());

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

/** This device's backup for `date`, tagged so devices sharing a folder keep apart. */
const fileFor = (deps: DataDeps, date: string) =>
  backupFileName(date, backupTag('phone', deps.store.deviceId));

/** Daily database copies while the app is open (Android pauses the timer off screen). */
export function startBackups(deps: DataDeps): Cancel {
  return startDailyBackups({
    scheduler: deps.platform.scheduler,
    today: () => today(deps),
    fileName: (date) => fileFor(deps, date),
    backup: (name) => createBackup(deps, name, false),
  });
}

/** "Back up now": replaces today's copy with a fresh one. */
export function backUpNow(deps: DataDeps): Promise<BackupList> {
  return createBackup(deps, fileFor(deps, today(deps)), true);
}

/**
 * "Also save backups to…": asks for a folder (outside the app, so the copies outlive an
 * uninstall), keeps it, and copies today's backup there now. Null when the picker is closed.
 */
export async function pickBackupFolder(deps: DataDeps): Promise<BackupList | null> {
  const folder = await deps.platform.files.pickBackupFolder();
  if (!folder) return null;
  await saveBackupFolder(deps.store, folder);
  return createBackup(deps, fileFor(deps, today(deps)), false);
}

/** Stops saving backups to the folder; the copies already there stay. */
export function stopBackupFolder({ store }: DataDeps): Promise<void> {
  return saveBackupFolder(store, null);
}

/**
 * "Export everything" (security spec §12): one AES-256 ZIP locked with the recovery key, or plain
 * JSON + CSV in a new dated folder, saved where the person picks. The name of what was saved, or
 * null when they close the picker.
 */
export async function exportEverything(
  { store, platform }: DataDeps,
  kind: ExportKind,
): Promise<string | null> {
  const key = kind === 'encrypted' ? await loadRecoveryKey(platform.secrets) : null;
  if (kind === 'encrypted' && !key) {
    throw new ValidationError(
      'export_needs_recovery_key',
      'Encrypted exports need your recovery key',
    );
  }
  const data = await store.exportData();
  const name = exportFolderName(data.exportedAt, appTimeZone());
  if (!key) return platform.files.writeExport(name, exportFiles(data));
  // ZIP dates are local and have no zone, which a Date gives.
  const zip = await lockedExportZip(exportFiles(data), key, new Date(data.exportedAt));
  return platform.files.writeExportZip(`${name}.zip`, zip);
}
