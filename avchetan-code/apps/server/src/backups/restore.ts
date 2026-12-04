import { readdir, readFile } from 'node:fs/promises';
import { ValidationError } from '@avchetan/shared';
import { decryptBackup, isAgeFile, parseRecoveryKey, type RecoveryKey } from '@avchetan/sync';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';

/**
 * The recovery keys in `text`: one per line, or a saved key file (whose `#` lines are notes).
 * Lines that aren't a key are skipped, so the whole saved file can be passed.
 */
export function recoveryKeysIn(text: string): RecoveryKey[] {
  return text.split('\n').flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return [];
    try {
      return [parseRecoveryKey(trimmed)];
    } catch {
      return [];
    }
  });
}

/**
 * Unpacks a hub snapshot into an empty PGlite data folder. The hub must be stopped, and the
 * current folder moved aside first: this never overwrites one. An encrypted snapshot (`.age`,
 * from v0.6.0) needs one of the recovery `keys`; one made before is plain.
 */
export async function restoreSnapshot(
  snapshotFile: string,
  dataDir: string,
  keys: RecoveryKey[] = [],
): Promise<void> {
  const existing = await readdir(dataDir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  if (existing.length > 0) {
    throw new ValidationError(
      'restore_target_not_empty',
      'The data folder is not empty. Stop the hub and move the folder aside first',
      { details: { dataDir } },
    );
  }
  const file = new Uint8Array(await readFile(snapshotFile));
  if (isAgeFile(file) && keys.length === 0) {
    throw new ValidationError(
      'backup_needs_recovery_key',
      'This backup is encrypted: give the recovery key to restore it',
    );
  }
  const plain = isAgeFile(file) ? await decryptBackup(file, keys) : file;
  const tarball = new Blob([new Uint8Array(plain)]);
  const client = await PGlite.create(dataDir, { loadDataDir: tarball, extensions: { vector } });
  // The restored hub lacks what devices sent since the snapshot; a new epoch on the next start
  // tells them to send everything again (sync-protocol.md). A snapshot older than the column
  // gets it empty from its migration, which does the same.
  await client.exec(`do $$ begin
    if exists (select 1 from information_schema.columns
               where table_name = 'server_meta' and column_name = 'data_epoch') then
      update server_meta set data_epoch = null;
    end if;
  end $$`);
  await client.close();
}
