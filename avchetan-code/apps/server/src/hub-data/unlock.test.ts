import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { newRecoveryKey, type RecoveryKey } from '@avchetan/sync';
import { describe, expect, it } from 'vitest';
import { encodeDataKey } from './data-key';
import { readableHubs } from './test-hub';
import { unlockHub } from './unlock';

const { newHub, recoveryKey } = readableHubs();
const gives =
  (...keys: RecoveryKey[]) =>
  async () =>
    keys;
const neverAsked = async () => {
  throw new Error('asked for a key it did not need');
};

describe('unlocking a hub whose data key is lost', () => {
  it('puts the key back with the recovery key, and only with that one', async () => {
    const { options, openAndCheck } = newHub();
    const { dataDir, keySource } = options;
    expect(await unlockHub(dataDir, keySource, neverAsked)).toBe('not_encrypted');
    await openAndCheck(true);
    const file = keySource.file ?? '';
    const key = await readFile(file, 'utf8');
    expect(await unlockHub(dataDir, keySource, neverAsked)).toBe('opens_already');

    rmSync(file);
    await expect(unlockHub(dataDir, keySource, gives())).rejects.toMatchObject({
      code: 'hub_data_needs_recovery_key',
    });
    await expect(unlockHub(dataDir, keySource, gives(newRecoveryKey()))).rejects.toMatchObject({
      code: 'backup_key_wrong',
    });
    expect(await unlockHub(dataDir, keySource, gives(recoveryKey))).toBe('opened');
    expect(await readFile(file, 'utf8')).toBe(key);

    await writeFile(file, 'damaged');
    expect(await unlockHub(dataDir, keySource, gives(recoveryKey))).toBe('opened');
    expect(await readFile(file, 'utf8')).toBe(key);

    // A key in the settings wins over the file, so writing the file wouldn't help.
    const configured = encodeDataKey(randomBytes(64));
    expect(await unlockHub(dataDir, { ...keySource, configured }, gives(recoveryKey))).toBe(
      'setting_is_another',
    );
    await openAndCheck(true);
  }, 120_000);
});
