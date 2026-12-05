import { describe, expect, it, vi } from 'vitest';
import { openTestStore } from '../../testing';
import { backUpWithFolder, loadBackupFolder, saveBackupFolder } from './backup-folder';

const USB = { location: 'E:\\Avchetan backups', name: 'E:\\Avchetan backups' };

describe('backup folder', () => {
  it('is off until a folder is picked, and the backup gets no folder', async () => {
    const { store } = await openTestStore();
    const run = vi.fn(async () => ({ folderProblem: null }));

    expect(await loadBackupFolder(store)).toEqual({ folder: null, problem: null });
    await backUpWithFolder(store, run);
    expect(run).toHaveBeenCalledWith(null);
  });

  it('hands the picked folder to the backup and keeps how the copy went', async () => {
    const { store } = await openTestStore();
    await saveBackupFolder(store, USB);

    await backUpWithFolder(store, async (folder) => {
      expect(folder).toEqual(USB);
      return { folderProblem: 'backup_folder_missing' as const };
    });
    expect(await loadBackupFolder(store)).toEqual({
      folder: USB,
      problem: 'backup_folder_missing',
    });

    // The drive is back: the next backup clears the warning.
    await backUpWithFolder(store, async () => ({ folderProblem: null }));
    expect((await loadBackupFolder(store)).problem).toBeNull();
  });

  it('starts a new choice, or stopping, without the old warning', async () => {
    const { store } = await openTestStore();
    await saveBackupFolder(store, USB);
    await backUpWithFolder(store, async () => ({ folderProblem: 'backup_folder_failed' as const }));

    const other = { location: 'D:\\OneDrive\\Backups', name: 'D:\\OneDrive\\Backups' };
    await saveBackupFolder(store, other);
    expect(await loadBackupFolder(store)).toEqual({ folder: other, problem: null });

    await saveBackupFolder(store, null);
    expect(await loadBackupFolder(store)).toEqual({ folder: null, problem: null });
  });

  it('never fails the backup over the folder', async () => {
    const { store } = await openTestStore();
    await saveBackupFolder(store, USB);
    const result = await backUpWithFolder(store, async () => ({
      folderProblem: 'backup_folder_failed' as const,
      files: ['avchetan-2026-12-05.db.age'],
    }));
    expect(result.files).toEqual(['avchetan-2026-12-05.db.age']);
  });
});
