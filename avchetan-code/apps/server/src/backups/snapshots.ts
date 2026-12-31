import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startDailyBackups } from '@avchetan/db/sqlite';
import {
  type Cancel,
  localDate,
  type Scheduler,
  systemTimeZone,
  ValidationError,
} from '@avchetan/shared';
import { encryptBackup } from '@avchetan/sync';

/**
 * The server's daily backups (security spec §10, deployment-modes.md): a snapshot of the PGlite
 * data folder on a hub, a `pg_dump` on Postgres. Every device also holds a full copy, so this
 * guards against losing the server's own state: its devices, its keys and its search index.
 *
 * Each copy is encrypted to the recovery key's public half, the only half the server holds, and
 * checked by opening it with the file's own one-time key before older copies are pruned. Copies
 * made before v0.6.0 (no `.age`) stay readable and are pruned in the normal way.
 */

export type BackupKind = {
  /** The file for a local day. */
  fileName: (date: string) => string;
  /** Names of this kind, encrypted or made before v0.6.0. */
  pattern: RegExp;
};

export const HUB_SNAPSHOTS: BackupKind = {
  fileName: (date) => `hub-${date}.tar.gz.age`,
  pattern: /^hub-\d{4}-\d{2}-\d{2}\.tar\.gz(\.age)?$/,
};

export const POSTGRES_DUMPS: BackupKind = {
  fileName: (date) => `avchetan-${date}.sql.gz.age`,
  pattern: /^avchetan-\d{4}-\d{2}-\d{2}\.sql\.gz(\.age)?$/,
};

/** Backups of `kind` in `dir`, newest first. */
export async function listBackups(dir: string, kind: BackupKind): Promise<string[]> {
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return names.filter((name) => kind.pattern.test(name)).sort((a, b) => b.localeCompare(a));
}

export type WriteBackupOptions = {
  kind: BackupKind;
  dir: string;
  name: string;
  keep: number;
  /** The plain copy: a gzipped tarball or dump. */
  make: () => Promise<Uint8Array>;
  /** The recovery key's public half, or null while no device has set one. */
  recipient: () => Promise<string | null>;
};

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

/**
 * Writes today's encrypted copy unless it exists, checks it by opening it, then keeps the newest
 * `keep`. Without a recovery key it makes none (`backup_needs_recovery_key`): never a plain one.
 * A copy that fails the check is kept aside as `<name>.failed` and the older ones stay.
 */
export async function writeBackup(options: WriteBackupOptions): Promise<void> {
  const { dir, name, keep, kind } = options;
  await mkdir(dir, { recursive: true });
  const target = join(dir, name);
  const exists = await stat(target).then(
    () => true,
    () => false,
  );
  if (!exists) {
    const recipient = await options.recipient();
    if (!recipient) {
      throw new ValidationError(
        'backup_needs_recovery_key',
        'Backups wait for your recovery key: no device has set one yet',
      );
    }
    const plain = await options.make();
    const backup = await encryptBackup(plain, recipient);
    const partial = `${target}.partial`;
    await writeFile(partial, backup.file);
    const opened = await backup.reopen(await readFile(partial)).then(
      (bytes) => same(bytes, plain),
      () => false,
    );
    if (!opened) {
      await rename(partial, `${target}.failed`);
      throw new ValidationError(
        'backup_check_failed',
        'A new backup didn’t open correctly, so the earlier ones were kept',
      );
    }
    await rename(partial, target);
  }
  for (const old of (await listBackups(dir, kind)).slice(keep)) await rm(join(dir, old));
}

export function startServerBackups(options: {
  kind: BackupKind;
  make: () => Promise<Uint8Array>;
  recipient: () => Promise<string | null>;
  dir: string;
  scheduler: Scheduler;
  now: () => string;
}): Cancel {
  const { kind, make, recipient, dir } = options;
  return startDailyBackups({
    scheduler: options.scheduler,
    today: () => localDate(options.now(), systemTimeZone()),
    fileName: kind.fileName,
    backup: (name, keep) => writeBackup({ kind, dir, name, keep, make, recipient }),
  });
}

const KEEP_SNAPSHOTS = 7;

/** Today's snapshot of a hub at once, unless it is there: before the hub's folder is changed. */
export async function hubSnapshotToday(
  dir: string,
  now: string,
  dump: () => Promise<Blob>,
  recipient: string,
): Promise<void> {
  await writeBackup({
    kind: HUB_SNAPSHOTS,
    dir,
    name: HUB_SNAPSHOTS.fileName(localDate(now, systemTimeZone())),
    keep: KEEP_SNAPSHOTS,
    make: async () => new Uint8Array(await (await dump()).arrayBuffer()),
    recipient: async () => recipient,
  });
}
