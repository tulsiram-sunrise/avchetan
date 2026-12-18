import type { TimeZoneCache } from '@avchetan/core';
import {
  BACKUPS_KEPT,
  type BackupFolder,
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
import { type Cancel, localDate } from '@avchetan/shared';
import type { BackupList } from '../native/data-files';
import type { Platform } from '../platform';

type DataDeps = { store: ClientStore; platform: Platform; timeZone: TimeZoneCache };

const today = ({ store, timeZone }: DataDeps) => localDate(store.clock.now(), timeZone.current());

/** One backup, also copied to the folder picked in Your data, if any. */
function createBackup(deps: DataDeps, name: string, replace: boolean): Promise<BackupList> {
  return backUpWithFolder(deps.store, (folder) =>
    deps.platform.files.createBackup(name, BACKUPS_KEPT, replace, folder?.location ?? null),
  );
}

/** This device's backup for `date`, tagged so devices sharing a folder keep apart. */
const fileFor = (deps: DataDeps, date: string) =>
  backupFileName(date, backupTag('pc', deps.store.deviceId));

/** Daily database copies; only the dock runs this, as it never closes. */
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
 * "Also save backups to…": asks for a folder, keeps it, and copies today's backup there now
 * (made first if the dock hasn't yet). Null when the picker is closed.
 */
export async function pickBackupFolder(deps: DataDeps): Promise<BackupList | null> {
  const path = await deps.platform.files.pickBackupFolder();
  if (path === null) return null;
  const folder: BackupFolder = { location: path, name: path };
  await saveBackupFolder(deps.store, folder);
  return createBackup(deps, fileFor(deps, today(deps)), false);
}

/** Stops saving backups to the folder; the copies already there stay. */
export function stopBackupFolder({ store }: DataDeps): Promise<void> {
  return saveBackupFolder(store, null);
}

/**
 * "Export everything" (security spec §12): one AES-256 ZIP locked with the recovery key, or plain
 * JSON + CSV in a new dated folder. Returns the path of the ZIP or the folder.
 */
export async function exportEverything(
  { store, platform, timeZone }: DataDeps,
  kind: ExportKind,
): Promise<string> {
  const data = await store.exportData();
  const name = exportFolderName(data.exportedAt, timeZone.current());
  if (kind === 'encrypted') {
    const { file } = await platform.files.writeExportZip(name, exportFiles(data));
    return file;
  }
  const { folder } = await platform.files.writeExport(name, exportFiles(data));
  return folder;
}
