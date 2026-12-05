import { createLogger } from '@avchetan/shared';
import { z } from 'zod';
import { defineSetting } from './settings';
import type { ClientStore } from './store';

/**
 * Backups also saved to a folder the person picks (security spec §11): a OneDrive or Google
 * Drive folder, a USB drive, or on Android any folder the system picker offers. Off until one is
 * picked. Each app copies its newest encrypted backup there and keeps the last `BACKUPS_KEPT`;
 * this keeps the choice and how the last copy went.
 */

const log = createLogger('backup-folder');

export const backupFolderSchema = z.object({
  /** A full path on the PC; the folder's `content://` address on Android. */
  location: z.string().min(1),
  /** What Your data shows: the path on the PC, the folder's name on Android. */
  name: z.string(),
});
export type BackupFolder = z.infer<typeof backupFolderSchema>;

/** Why the last copy to the folder didn't happen; each has its section in troubleshooting.md. */
export const BACKUP_FOLDER_PROBLEMS = ['backup_folder_missing', 'backup_folder_failed'] as const;
export type BackupFolderProblem = (typeof BACKUP_FOLDER_PROBLEMS)[number];

/** A stored setting can't be null (`settings.value` is NOT NULL): `'none'` stands for it. */
const NONE = 'none';
export const BACKUP_FOLDER = defineSetting(
  'backup.folder',
  z.union([backupFolderSchema, z.literal(NONE)]),
  NONE,
);
export const BACKUP_FOLDER_PROBLEM = defineSetting(
  'backup.folder_problem',
  z.enum([...BACKUP_FOLDER_PROBLEMS, NONE]),
  NONE,
);

const orNull = <T>(value: T | typeof NONE): T | null => (value === NONE ? null : value);

async function loadFolder(db: ClientStore['db']): Promise<BackupFolder | null> {
  return orNull(await BACKUP_FOLDER.load(db));
}

export type BackupFolderState = {
  folder: BackupFolder | null;
  problem: BackupFolderProblem | null;
};

export async function loadBackupFolder(store: ClientStore): Promise<BackupFolderState> {
  const [folder, problem] = await Promise.all([
    loadFolder(store.db),
    BACKUP_FOLDER_PROBLEM.load(store.db),
  ]);
  return { folder, problem: folder ? orNull(problem) : null };
}

/** Picks (or, with null, stops using) the folder; a new choice starts with no problem. */
export async function saveBackupFolder(
  store: ClientStore,
  folder: BackupFolder | null,
): Promise<void> {
  await store.write(async (tx) => {
    const now = store.clock.now();
    await BACKUP_FOLDER.save(tx, folder ?? NONE, now);
    await BACKUP_FOLDER_PROBLEM.save(tx, NONE, now);
  });
}

/**
 * One backup with the chosen folder: `run` makes it and copies it to `folder` (null when none is
 * picked) and says what went wrong with the copy, then that is kept for Your data. A folder
 * problem never fails the backup itself.
 */
export async function backUpWithFolder<T extends { folderProblem: BackupFolderProblem | null }>(
  store: ClientStore,
  run: (folder: BackupFolder | null) => Promise<T>,
): Promise<T> {
  const folder = await loadFolder(store.db);
  const result = await run(folder);
  if (!folder) return result;
  if (result.folderProblem) log.warn('backup folder copy failed', { code: result.folderProblem });
  const problem = result.folderProblem ?? NONE;
  if ((await BACKUP_FOLDER_PROBLEM.load(store.db)) !== problem) {
    await store.write((tx) => BACKUP_FOLDER_PROBLEM.save(tx, problem, store.clock.now()));
  }
  return result;
}
