import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { restoreSnapshot } from '../backups/restore';
import { HUB_SNAPSHOTS, hubSnapshotToday, listBackups } from '../backups/snapshots';
import { openPglite } from '../db/client';
import { nodeDisk } from '../db/encrypted/disk';
import { hubFolderState, hubPaths } from './folder';
import { openHub } from './open-hub';
import { countNotes, ROWS, readableHubs, SECRET } from './test-hub';
import { NOW } from './test-hub-options';

const { newHub, recoveryKey } = readableHubs();

describe('openHub', () => {
  it('encrypts a readable hub: every row, nothing readable, a snapshot first', async () => {
    const { dir, options, openAndCheck, filesWith } = newHub();
    expect(filesWith(SECRET).length).toBeGreaterThan(0);
    const files = readdirSync(options.dataDir, { recursive: true, withFileTypes: true });
    let flushed = 0;
    let flushedInTime = 0;
    const sync = (fd: number) => {
      nodeDisk.sync(fd);
      flushed += 1;
    };
    const backups = join(dir, 'backups');
    options.snapshot = (dump, recipient) => hubSnapshotToday(backups, NOW, dump, recipient);
    options.disk = { ...nodeDisk, sync };
    options.reached = (step) => {
      if (step === 'copied') flushedInTime = flushed;
    };
    await openAndCheck(true);
    expect(flushedInTime).toBeGreaterThanOrEqual(files.filter((each) => each.isFile()).length);
    expect(filesWith(SECRET)).toEqual([]);
    expect(readdirSync(options.dataDir).sort()).toEqual([
      'PG_VERSION',
      'data-key.json',
      'encrypted',
    ]);
    await openAndCheck(true);

    const [snapshot = ''] = await listBackups(backups, HUB_SNAPSHOTS);
    const restored = join(dir, 'restored');
    await restoreSnapshot(join(backups, snapshot), restored, [recoveryKey]);
    const old = await openPglite(restored);
    expect(await countNotes(old)).toBe(ROWS);
    await old.close();
  }, 120_000);

  it('stays readable without a place for a key, or a recovery key', async () => {
    const { dir, options } = newHub();
    const noKey = await openHub({ ...options, keySource: {} });
    expect(noKey.readable).toBe('no_key_setting');
    await noKey.database.client.exec('update server_meta set recovery_recipient = null');
    await noKey.database.close();
    const noRecovery = await openHub(options);
    expect(noRecovery.readable).toBe('no_recovery_key');
    expect(existsSync(join(dir, 'secrets'))).toBe(false);
    await noRecovery.database.close();
  }, 120_000);

  it('stays on its readable data when the disk is too full', async () => {
    const { options } = newHub();
    const hub = await openHub({ ...options, freeBytes: async () => 1024 });
    expect(hub.readable).toBe('failed');
    expect(await countNotes(hub.database)).toBe(ROWS);
    await hub.database.close();
    expect(hubFolderState(options.dataDir)).toBe('readable');
  }, 120_000);

  it('makes an older hub refuse the folder instead of starting empty', async () => {
    const { options, openAndCheck } = newHub();
    await openAndCheck(true);
    // How v0.11.0 opens its data.
    await expect(PGlite.create(options.dataDir)).rejects.toThrow();
    expect(existsSync(hubPaths(options.dataDir).encrypted)).toBe(true);
    await openAndCheck(true);
  }, 120_000);
});
