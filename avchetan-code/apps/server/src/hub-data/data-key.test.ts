import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { newRecoveryKey, recoveryRecipientOf } from '@avchetan/sync';
import { describe, expect, it } from 'vitest';
import { DATA_KEY_BYTES } from '../db/encrypted/page-cipher';
import { openHub } from './open-hub';
import { readableHubs } from './test-hub';

const { newHub, recoveryKey } = readableHubs();

describe('the hub data key', () => {
  it('opens with the recovery key when its own key is lost, or is another', async () => {
    const { options, openAndCheck } = newHub();
    await openAndCheck(true);
    const file = options.keySource.file ?? '';
    const key = await readFile(file, 'utf8');
    rmSync(file);
    await expect(openHub(options)).rejects.toMatchObject({ code: 'hub_data_needs_recovery_key' });
    expect(existsSync(file)).toBe(false);
    options.recoveryKeys = [newRecoveryKey()];
    await expect(openHub(options)).rejects.toMatchObject({ code: 'backup_key_wrong' });
    options.recoveryKeys = [recoveryKey];
    await openAndCheck(true);
    expect(await readFile(file, 'utf8')).toBe(key);

    await writeFile(file, `${randomBytes(DATA_KEY_BYTES).toString('base64url')}\n`);
    await openAndCheck(true);
    await writeFile(file, 'damaged');
    await expect(openHub(options)).rejects.toMatchObject({ code: 'hub_data_key_invalid' });
  }, 120_000);

  it('seals the key again for a new recovery key', async () => {
    const { options, openAndCheck } = newHub();
    const next = newRecoveryKey();
    const hub = await openHub(options);
    await hub.recoveryKeyChanged(recoveryRecipientOf(next));
    await hub.database.close();
    rmSync(options.keySource.file ?? '');
    options.recoveryKeys = [recoveryKey];
    await expect(openHub(options)).rejects.toMatchObject({ code: 'backup_key_wrong' });
    options.recoveryKeys = [next];
    await openAndCheck(true);
  }, 120_000);

  it('seals the key it uses, not one lost after an earlier try', async () => {
    const { options, openAndCheck } = newHub();
    const reached = () => {
      throw new Error('disk trouble');
    };
    const { database } = await openHub({ ...options, reached });
    await database.close();
    rmSync(options.keySource.file ?? '');
    await openAndCheck(true);
    rmSync(options.keySource.file ?? '');
    options.recoveryKeys = [recoveryKey];
    await openAndCheck(true);
  }, 120_000);
});
