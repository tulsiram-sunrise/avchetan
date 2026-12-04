import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decryptBackup, newRecoveryKey, recoveryRecipientOf } from '@avchetan/sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUB_SNAPSHOTS, listBackups, POSTGRES_DUMPS, writeBackup } from './snapshots';

/** Set by one test: the written copy then opens to other bytes, as a damaged one would. */
let damageOnReopen = false;

vi.mock('@avchetan/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@avchetan/sync')>();
  return {
    ...actual,
    encryptBackup: async (plain: Uint8Array, to: string) => {
      const backup = await actual.encryptBackup(plain, to);
      return {
        ...backup,
        reopen: async (file: Uint8Array) =>
          damageOnReopen ? new Uint8Array(plain.length) : backup.reopen(file),
      };
    },
  };
});

let dir: string;
const key = newRecoveryKey();
const recipient = async () => recoveryRecipientOf(key);
const TARBALL = new TextEncoder().encode('made-up tarball');

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'avchetan-snapshots-'));
});

afterEach(async () => {
  damageOnReopen = false;
  await rm(dir, { recursive: true, force: true });
});

const write = (name: string, options: Partial<Parameters<typeof writeBackup>[0]> = {}) =>
  writeBackup({
    kind: HUB_SNAPSHOTS,
    dir,
    name,
    keep: 2,
    make: async () => TARBALL,
    recipient,
    ...options,
  });

describe('writeBackup', () => {
  it('writes once per name, encrypted to the recovery key, and keeps the newest', async () => {
    const make = vi.fn(async () => TARBALL);
    for (const day of ['01', '02', '03']) {
      await write(HUB_SNAPSHOTS.fileName(`2026-11-${day}`), { make });
    }
    await write(HUB_SNAPSHOTS.fileName('2026-11-03'), { make });
    await writeFile(join(dir, 'notes.txt'), 'not a snapshot');

    expect(make).toHaveBeenCalledTimes(3);
    expect(await listBackups(dir, HUB_SNAPSHOTS)).toEqual([
      'hub-2026-11-03.tar.gz.age',
      'hub-2026-11-02.tar.gz.age',
    ]);
    const file = new Uint8Array(await readFile(join(dir, 'hub-2026-11-03.tar.gz.age')));
    expect(await decryptBackup(file, [key])).toEqual(TARBALL);
  });

  it('prunes snapshots made before v0.6.0 in the same count', async () => {
    await writeFile(join(dir, 'hub-2026-11-01.tar.gz'), 'old plain snapshot');
    await writeFile(join(dir, 'hub-2026-11-02.tar.gz'), 'old plain snapshot');

    await write(HUB_SNAPSHOTS.fileName('2026-11-03'));

    expect(await listBackups(dir, HUB_SNAPSHOTS)).toEqual([
      'hub-2026-11-03.tar.gz.age',
      'hub-2026-11-02.tar.gz',
    ]);
  });

  it('makes no backup, plain or not, while no device has set a recovery key', async () => {
    const make = vi.fn(async () => TARBALL);

    await expect(
      write(HUB_SNAPSHOTS.fileName('2026-11-03'), { make, recipient: async () => null }),
    ).rejects.toMatchObject({ code: 'backup_needs_recovery_key' });
    expect(make).not.toHaveBeenCalled();
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps a copy that fails the check aside, and the older ones', async () => {
    await write(HUB_SNAPSHOTS.fileName('2026-11-01'));
    damageOnReopen = true;

    await expect(write(HUB_SNAPSHOTS.fileName('2026-11-02'))).rejects.toMatchObject({
      code: 'backup_check_failed',
    });
    expect((await readdir(dir)).sort()).toEqual([
      'hub-2026-11-01.tar.gz.age',
      'hub-2026-11-02.tar.gz.age.failed',
    ]);
  });

  it('names Postgres dumps by day too', async () => {
    await write(POSTGRES_DUMPS.fileName('2026-11-03'), { kind: POSTGRES_DUMPS });

    expect(await listBackups(dir, POSTGRES_DUMPS)).toEqual(['avchetan-2026-11-03.sql.gz.age']);
  });

  it('lists nothing for a folder that does not exist yet', async () => {
    expect(await listBackups(join(dir, 'missing'), HUB_SNAPSHOTS)).toEqual([]);
  });
});
