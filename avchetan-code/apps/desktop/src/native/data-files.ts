import { BACKUP_FOLDER_PROBLEMS, type ExportFile } from '@avchetan/db/sqlite';
import { z } from 'zod';
import { callNative, type Invoke } from './ipc';

const backupListSchema = z.object({
  folder: z.string(),
  /** Newest first. */
  files: z.array(z.object({ name: z.string(), sizeBytes: z.number().int().nonnegative() })),
  /** Why the copy to the chosen folder didn't happen; null when it did or none is chosen. */
  folderProblem: z.enum(BACKUP_FOLDER_PROBLEMS).nullable(),
});
export type BackupList = z.infer<typeof backupListSchema>;

export type DataFolder = 'backups' | 'exports' | 'logs';

/**
 * This PC's database (security spec §13): `encrypted`, or plain while it waits for the recovery
 * key, until the next start once the key is here, or after encrypting it failed at this start.
 */
export const DB_ENCRYPTION = [
  'encrypted',
  'waits_for_recovery_key',
  'encrypts_at_next_start',
  'encrypt_failed',
] as const;
export type DbEncryption = (typeof DB_ENCRYPTION)[number];

/** Backup and export files, and the folders they and the log file are in (src-tauri/src/commands/data.rs). */
export function createDataFiles(invoke: Invoke) {
  return {
    listBackups: () => callNative(invoke, 'backup_list', {}, backupListSchema),
    /** Also copies it to `copyTo`, the folder picked in Your data (security spec §11). */
    createBackup: (name: string, keep: number, replace: boolean, copyTo: string | null) =>
      callNative(invoke, 'backup_create', { name, keep, replace, copyTo }, backupListSchema),
    /** Asks which folder backups are also saved to; its path, or null when cancelled. */
    pickBackupFolder: () =>
      callNative(invoke, 'backup_folder_pick', {}, z.string().min(1).nullable()),
    /** Writes into `Documents/Avchetan exports/<folder>/` and returns that folder's path. */
    writeExport: (folder: string, files: readonly ExportFile[]) =>
      callNative(invoke, 'export_write', { folder, files }, z.object({ folder: z.string() })),
    /**
     * Writes `Documents/Avchetan exports/<name>.zip`, AES-256 locked with the recovery key, which
     * Rust reads from Credential Manager itself; returns the file's path.
     */
    writeExportZip: (name: string, files: readonly ExportFile[]) =>
      callNative(invoke, 'export_write_zip', { name, files }, z.object({ file: z.string() })),
    /** Also keeps the database key's copy encrypted to the current recovery key. */
    encryptionStatus: () => callNative(invoke, 'db_encryption_status', {}, z.enum(DB_ENCRYPTION)),
    /** The locked screen: the recovery key opens the database again. */
    unlockDatabase: (recoveryKey: string) =>
      callNative(invoke, 'db_unlock', { recoveryKey }, z.null()),
    /** The locked screen: moves the locked database aside and starts with a new one. */
    startFresh: () => callNative(invoke, 'db_start_fresh', {}, z.null()),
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
