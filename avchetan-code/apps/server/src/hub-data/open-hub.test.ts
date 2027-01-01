import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { recoveryRecipientOf } from '@avchetan/sync';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { restoreSnapshot } from '../backups/restore';
import { HUB_SNAPSHOTS, hubSnapshotToday, listBackups } from '../backups/snapshots';
import { nodeDisk } from '../db/encrypted/disk';
import type { HubDataState } from './data-state';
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

    const [snapshot = ''] = await listBackups(backups, HUB_SNAPSHOTS);
    // The desktop app gives the hub's key: the restored files are encrypted from the start.
    const again = newHub();
    rmSync(again.options.dataDir, { recursive: true });
    again.options.keySource = options.keySource;
    const { dataDir, keySource } = again.options;
    await restoreSnapshot(join(backups, snapshot), dataDir, [recoveryKey], keySource);
    expect(again.filesWith(SECRET)).toEqual([]);
    expect(hubFolderState(dataDir)).toBe('encrypted');
    await again.openAndCheck(true);
  }, 300_000);

  it('stays readable without a place for a key, or a recovery key', async () => {
    const { dir, options } = newHub();
    const states: HubDataState[] = [];
    options.onState = (state) => states.push(state);
    const noKey = await openHub({ ...options, keySource: {} });
    expect(noKey.readable).toBe('no_key_setting');
    expect(states).toEqual([]);
    await noKey.database.client.exec('update server_meta set recovery_recipient = null');
    await noKey.database.close();
    const noRecovery = await openHub(options);
    expect(noRecovery.readable).toBe('no_recovery_key');
    expect(existsSync(join(dir, 'secrets'))).toBe(false);
    await noRecovery.recoveryKeyChanged(recoveryRecipientOf(recoveryKey));
    expect(states).toEqual([{ kind: 'needs_recovery_key' }, { kind: 'ready' }]);
    await noRecovery.database.close();
  }, 300_000);

  it('stays on its readable data when the disk is too full', async () => {
    const { options } = newHub();
    const states: HubDataState[] = [];
    const onState = (state: HubDataState) => states.push(state);
    const hub = await openHub({ ...options, onState, freeBytes: async () => 1024 });
    expect(states).toEqual([
      { kind: 'encrypting' },
      { kind: 'failed', code: 'hub_encrypt_no_space', neededMb: expect.any(Number) },
    ]);
    expect(hub.readable).toBe('failed');
    expect(await countNotes(hub.database)).toBe(ROWS);
    await hub.database.close();
    expect(hubFolderState(options.dataDir)).toBe('readable');
  }, 300_000);

  it('makes an older hub refuse the folder instead of starting empty', async () => {
    const { options, openAndCheck } = newHub();
    await openAndCheck(true);
    // How v0.11.0 opens its data.
    await expect(PGlite.create(options.dataDir)).rejects.toThrow();
    expect(existsSync(hubPaths(options.dataDir).encrypted)).toBe(true);
    await openAndCheck(true);
  }, 300_000);
});
