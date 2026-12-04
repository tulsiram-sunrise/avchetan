import {
  BACKUPS_KEPT,
  backupFileName,
  type ClientStore,
  exportFiles,
  exportFolderName,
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

/** Daily database copies while the app is open (Android pauses the timer off screen). */
export function startBackups(deps: DataDeps): Cancel {
  return startDailyBackups({
    scheduler: deps.platform.scheduler,
    today: () => today(deps),
    backup: async (name, keep) =>
      deps.platform.files.createBackup(name, keep, await backupKey(deps)),
  });
}

/** "Back up now": replaces today's copy with a fresh one. */
export async function backUpNow(deps: DataDeps): Promise<BackupList> {
  const name = backupFileName(today(deps));
  return deps.platform.files.createBackup(name, BACKUPS_KEPT, await backupKey(deps), true);
}

/** Writes JSON + CSV into a new dated folder the person picks; null when they cancel. */
export async function exportEverything({ store, platform }: DataDeps): Promise<string | null> {
  const data = await store.exportData();
  const folderName = exportFolderName(data.exportedAt, systemTimeZone());
  return platform.files.writeExport(folderName, exportFiles(data));
}
