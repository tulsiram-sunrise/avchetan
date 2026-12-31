import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { AppError } from '@avchetan/shared';
import { type Disk, nodeDisk } from '../db/encrypted/disk';
import { EncryptedFile } from '../db/encrypted/encrypted-file';
import { PAGE, PageCipher } from '../db/encrypted/page-cipher';
import { createPglite } from '../db/pglite';
import { type Fingerprint, fingerprint, sameFingerprint } from './fingerprint';
import { hubPaths, renameSoon, tidyHubFolder } from './folder';

const CHUNK = 128 * PAGE;
/** Room for the logs and headers that come on top of the copy itself. */
const SPARE_BYTES = 128 * 1024 * 1024;

/** The points a crash is tested at, in order. */
export const SWITCH_STEPS = ['copying', 'copied', 'compared', 'switched'] as const;
export type SwitchStep = (typeof SWITCH_STEPS)[number];

function entriesOf(dataDir: string) {
  const ours = Object.values(hubPaths(dataDir)).filter((path) => !path.endsWith('PG_VERSION'));
  return readdirSync(dataDir, { recursive: true, withFileTypes: true })
    .map((each) => ({ path: join(each.parentPath, each.name), isFolder: each.isDirectory() }))
    .filter(({ path }) => !ours.some((own) => path === own || path.startsWith(join(own, '/'))));
}

/** A second copy has to fit beside the first. */
export async function checkSpace(
  dataDir: string,
  freeBytes = async () => {
    const { bavail, bsize } = await statfs(dataDir);
    return bavail * bsize;
  },
): Promise<void> {
  const size = entriesOf(dataDir)
    .filter(({ isFolder }) => !isFolder)
    .reduce((sum, { path }) => sum + statSync(path).size, 0);
  const needed = Math.ceil(size * 1.1) + SPARE_BYTES;
  const free = await freeBytes();
  if (free >= needed) return;
  const neededMb = Math.ceil(needed / 1024 / 1024);
  throw new AppError(
    'hub_encrypt_no_space',
    `Encrypting the hub’s data needs ${neededMb} MB of free space`,
    { details: { neededMb, freeMb: Math.floor(free / 1024 / 1024) } },
  );
}

function copyEncrypted(disk: Disk, from: string, to: string, cipher: PageCipher): void {
  const fd = openSync(from, 'r');
  const file = EncryptedFile.create(disk, cipher, to, 0o600);
  try {
    const chunk = Buffer.allocUnsafe(CHUNK);
    for (let position = 0; ; ) {
      const read = readSync(fd, chunk, 0, CHUNK, position);
      if (read === 0) break;
      file.write(chunk.subarray(0, read), position);
      position += read;
    }
    file.sync();
  } finally {
    file.close();
    closeSync(fd);
  }
}

/**
 * Switches a stopped hub's readable folder to an encrypted one: copies every file, opens the copy
 * and compares every table with `before`, renames it into place, then deletes the readable files.
 * Stopped anywhere, `tidyHubFolder` finishes or undoes it, and no row is ever in no folder.
 */
export async function encryptHubFolder(options: {
  dataDir: string;
  key: Uint8Array;
  before: Fingerprint;
  /** Tests stop it here. */
  reached?: ((step: SwitchStep) => void) | undefined;
  disk?: Disk | undefined;
}): Promise<void> {
  const { dataDir, key, before, reached = () => {}, disk = nodeDisk } = options;
  const { copying, encrypted } = hubPaths(dataDir);
  const cipher = new PageCipher(key);
  const entries = entriesOf(dataDir);
  disk.mkdir(copying, 0o700);
  const target = (path: string) => join(copying, relative(dataDir, path));
  for (const { path, isFolder } of entries) if (isFolder) disk.mkdir(target(path), 0o700);
  const files = entries.filter(({ isFolder }) => !isFolder);
  for (const [index, { path }] of files.entries()) {
    if (index === Math.floor(files.length / 2)) reached('copying');
    copyEncrypted(disk, path, target(path), cipher);
  }
  for (const { path, isFolder } of entries) if (isFolder) disk.syncDir(target(path));
  disk.syncDir(copying);
  reached('copied');

  const copy = await createPglite({ folder: copying, key });
  const after = await fingerprint(copy).finally(() => copy.close());
  if (!sameFingerprint(before, after)) {
    throw new AppError('hub_encrypt_failed', 'The encrypted copy differs from the hub’s data');
  }
  reached('compared');
  await renameSoon(copying, encrypted);
  reached('switched');
  await tidyHubFolder(dataDir);
}
