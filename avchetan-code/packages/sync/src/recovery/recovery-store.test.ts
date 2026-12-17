import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  newRecoveryKey,
  type RecoveryKey,
  recoveryKeyBytes,
  recoveryRecipientOf,
} from './recovery-key';
import {
  type HubRecovery,
  keepNewRecoveryKey,
  loadAllRecoveryKeys,
  loadRecoveryKey,
  loadRecoveryState,
  RECOVERY_KEY_SECRET,
  settleRecoveryKey,
} from './recovery-store';

let store: ClientStore;
let secrets: MemorySecretStore;
const old = newRecoveryKey();
const made = newRecoveryKey();
const neverMade = () => {
  throw new Error('no key should be made');
};

beforeEach(async () => {
  ({ store } = await openTestStore());
  secrets = new MemorySecretStore();
  await secrets.set(RECOVERY_KEY_SECRET, old);
});

/** A hub whose key is `made`, holding `copy` for this device; records what it was told. */
function hubWith(copy: RecoveryKey | null | 'fails', recipient = recoveryRecipientOf(made)) {
  const taken: string[] = [];
  const hub: HubRecovery = {
    recipient,
    setRecipient: async () => recipient,
    takeCopy: async () => {
      if (copy === 'fails') {
        throw Object.assign(new Error('offline'), { code: 'server_unreachable' });
      }
      return copy ? recoveryKeyBytes(copy) : null;
    },
    copyTaken: async (value) => {
      taken.push(value);
    },
  };
  return { hub, taken };
}

describe('settling takes a new key’s copy before asking (ADR-0037)', () => {
  it('keeps the copy as this device’s key, the old one with the older keys', async () => {
    const { hub, taken } = hubWith(made);

    expect(await settleRecoveryKey({ store, secrets }, hub, neverMade)).toBe('ready');
    expect(await loadAllRecoveryKeys(secrets)).toEqual([made, old]);
    expect(taken).toEqual([recoveryRecipientOf(made)]);
  });

  it('asks for the key when there is no copy, the copy is for another key, or the hub can’t be reached', async () => {
    for (const copy of [null, newRecoveryKey(), 'fails'] as const) {
      const { hub, taken } = hubWith(copy);

      expect(await settleRecoveryKey({ store, secrets }, hub, neverMade)).toBe('enter_key');
      expect(await loadRecoveryKey(secrets)).toBe(old);
      expect(taken).toEqual([]);
    }
  });

  it('asks the hub nothing when this device already holds its key', async () => {
    await secrets.set(RECOVERY_KEY_SECRET, made);
    let asked = false;
    const { hub } = hubWith(made);
    hub.takeCopy = async () => {
      asked = true;
      return null;
    };

    expect(await settleRecoveryKey({ store, secrets }, hub, neverMade)).toBe('show_once');
    expect(asked).toBe(false);
  });

  it('still keeps the key when the hub isn’t told it was taken', async () => {
    const { hub } = hubWith(made);
    hub.copyTaken = async () => {
      throw new Error('offline');
    };

    expect(await settleRecoveryKey({ store, secrets }, hub, neverMade)).toBe('ready');
    expect(await loadRecoveryKey(secrets)).toBe(made);
  });

  it('works with a hub from before v0.7.0, which has no copies', async () => {
    const { hub } = hubWith(null);
    delete hub.takeCopy;
    delete hub.copyTaken;

    expect(await settleRecoveryKey({ store, secrets }, hub, neverMade)).toBe('enter_key');
  });
});

describe('the new key this PC made', () => {
  it('is kept and shown once, the old one kept to open older backups', async () => {
    await keepNewRecoveryKey({ store, secrets }, made, recoveryRecipientOf(made));

    expect(await loadRecoveryState({ store, secrets })).toBe('show_once');
    expect(await loadAllRecoveryKeys(secrets)).toEqual([made, old]);
  });

  it('without a hub, is kept all the same', async () => {
    await keepNewRecoveryKey({ store, secrets }, made, null);

    expect(await loadRecoveryKey(secrets)).toBe(made);
    expect(await loadRecoveryState({ store, secrets })).toBe('show_once');
  });
});
