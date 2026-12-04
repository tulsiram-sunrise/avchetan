import type { ExportFile } from '@avchetan/db/sqlite';
import { z } from 'zod';
import { callNative, type Invoke } from './ipc';

const backupListSchema = z.object({
  folder: z.string(),
  /** Newest first. */
  files: z.array(z.object({ name: z.string(), sizeBytes: z.number().int().nonnegative() })),
});
export type BackupList = z.infer<typeof backupListSchema>;

export type DataFolder = 'backups' | 'exports' | 'logs';

/** Backup and export files, and the folders they and the log file are in (src-tauri/src/commands/data.rs). */
export function createDataFiles(invoke: Invoke) {
  return {
    listBackups: () => callNative(invoke, 'backup_list', {}, backupListSchema),
    createBackup: (name: string, keep: number, replace = false) =>
      callNative(invoke, 'backup_create', { name, keep, replace }, backupListSchema),
    /** Writes into `Documents/Avchetan exports/<folder>/` and returns that folder's path. */
    writeExport: (folder: string, files: readonly ExportFile[]) =>
      callNative(invoke, 'export_write', { folder, files }, z.object({ folder: z.string() })),
    openFolder: (folder: DataFolder) =>
      callNative(invoke, 'data_folder_open', { folder }, z.null()),
    /**
     * Copies text kept out of Windows' clipboard history and cloud clipboard (ADR-0036): the
     * recovery key, and pairing codes that carry it.
     */
    copyPrivate: (text: string) =>
      callNative(invoke, 'clipboard_write_private', { text }, z.null()),
    /** Asks where to save the recovery key file; the path, or null when cancelled. */
    saveRecoveryKey: (text: string) =>
      callNative(invoke, 'recovery_key_save', { text }, z.string().nullable()),
  };
}

export type DataFiles = ReturnType<typeof createDataFiles>;
