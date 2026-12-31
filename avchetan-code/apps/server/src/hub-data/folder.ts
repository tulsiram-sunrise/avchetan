import { existsSync } from 'node:fs';
import { open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createLogger, toAppError } from '@avchetan/shared';
import { nodeDisk } from '../db/encrypted/disk';

const log = createLogger('hub-data');

/**
 * A hub's data folder (ADR-0045). Before: Postgres' readable files. After:
 *
 *   encrypted/      the database, every file encrypted
 *   data-key.json   the key, sealed to the recovery key
 *   PG_VERSION      not a version: it stops an older hub, which would make an empty database here
 *
 * All in one folder, so it can be copied whole, and a Docker volume can hold it.
 */
export const hubPaths = (dataDir: string) => ({
  encrypted: join(dataDir, 'encrypted'),
  /** The encrypted copy until it is checked; renaming it is what switches the hub over. */
  copying: join(dataDir, 'encrypting'),
  sealedKey: join(dataDir, 'data-key.json'),
  version: join(dataDir, 'PG_VERSION'),
});

const OLD_HUB_NOTE = 'encrypted by Avchetan v0.11.1 or newer\n';

export type HubFolderState = 'none' | 'readable' | 'encrypted';

export function hubFolderState(dataDir: string): HubFolderState {
  const paths = hubPaths(dataDir);
  if (existsSync(paths.encrypted)) return 'encrypted';
  return existsSync(paths.version) ? 'readable' : 'none';
}

/** Writes a small file so that a crash leaves the old one or the new one, never a part. */
export async function replaceFile(path: string, text: string): Promise<void> {
  const partial = `${path}.partial`;
  await writeFile(partial, text, { mode: 0o600 });
  const file = await open(partial, 'r+');
  await file.sync().finally(() => file.close());
  await renameSoon(partial, path);
}

/** Windows refuses a rename while a virus scanner reads the files, for a moment. */
export async function renameSoon(from: string, to: string): Promise<void> {
  for (let left = 10; ; left -= 1) {
    try {
      await rename(from, to);
      nodeDisk.syncDir(dirname(to));
      return;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (left === 0 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

/**
 * Finishes or undoes a switch that stopped part-way, at each start and after a failure. Until the
 * encrypted folder has its name the readable files are the hub's, so a copy is thrown away; from
 * then on they are leftovers, deleted only once an older hub can't mistake them for its data.
 */
export async function tidyHubFolder(dataDir: string): Promise<void> {
  const paths = hubPaths(dataDir);
  await rm(paths.copying, { recursive: true, force: true, maxRetries: 5 });
  if (hubFolderState(dataDir) !== 'encrypted') return;
  const kept = new Set([paths.encrypted, paths.sealedKey, paths.version]);
  const leftovers = (await readdir(dataDir))
    .map((name) => join(dataDir, name))
    .filter((path) => !kept.has(path));
  if (leftovers.length === 0 && existsSync(paths.version)) return;
  try {
    await replaceFile(paths.version, OLD_HUB_NOTE);
    for (const path of leftovers) {
      await rm(path, { recursive: true, force: true, maxRetries: 5 });
    }
  } catch (error) {
    // Another program holds one. The encrypted data is whole, so the hub starts all the same.
    log.warn('readable hub files not deleted yet', { code: toAppError(error).code });
  }
}
