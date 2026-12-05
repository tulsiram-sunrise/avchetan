import {
  BACKUPS_KEPT,
  type BackupFolder,
  backUpWithFolder,
  backupFileName,
  type ClientStore,
  exportFiles,
  exportFolderName,
  saveBackupFolder,
  startDailyBackups,
} from '@avchetan/db/sqlite';
import { type Cancel, localDate } from '@avchetan/shared';
import type { BackupList } from '../native/data-files';
import type { Platform } from '../platform';
import type { TimeZoneCache } from './time-zone';

type DataDeps = { store: ClientStore; platform: Platform; timeZone: TimeZoneCache };

const today = ({ store, timeZone }: DataDeps) => localDate(store.clock.now(), timeZone.current());

/** One backup, also copied to the folder picked in Your data, if any. */
function createBackup(deps: DataDeps, name: string, replace: boolean): Promise<BackupList> {
  return backUpWithFolder(deps.store, (folder) =>
    deps.platform.files.createBackup(name, BACKUPS_KEPT, replace, folder?.location ?? null),
  );
}

/** Daily database copies; only the dock runs this, as it never closes. */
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
 * "Also save backups to…": asks for a folder, keeps it, and copies today's backup there now
 * (made first if the dock hasn't yet). Null when the picker is closed.
 */
export async function pickBackupFolder(deps: DataDeps): Promise<BackupList | null> {
  const path = await deps.platform.files.pickBackupFolder();
  if (path === null) return null;
  const folder: BackupFolder = { location: path, name: path };
  await saveBackupFolder(deps.store, folder);
  return createBackup(deps, backupFileName(today(deps)), false);
}

/** Stops saving backups to the folder; the copies already there stay. */
export function stopBackupFolder({ store }: DataDeps): Promise<void> {
  return saveBackupFolder(store, null);
}

/** Writes JSON + CSV into a new dated folder and returns its path. */
export async function exportEverything({ store, platform, timeZone }: DataDeps): Promise<string> {
  const data = await store.exportData();
  const folderName = exportFolderName(data.exportedAt, timeZone.current());
  const { folder } = await platform.files.writeExport(folderName, exportFiles(data));
  return folder;
}
