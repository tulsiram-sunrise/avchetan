import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { loadRecoveryKey, saveServerUrls } from '@avchetan/sync';
import { describe, expect, it } from 'vitest';
import type { HubStatus } from '../native/hub';
import { finishSetup } from './first-run';
import { prepareRecoveryKey } from './recovery-key';

const noNetwork: HttpFetch = async () => {
  throw new TypeError('fetch failed');
};

function hubTurned(enabled: boolean) {
  const status = {
    phase: enabled ? 'running' : 'off',
    config: { enabled, port: 8787, extraction: null, analysis: null, embedding: null },
  } as HubStatus;
  return { status: async () => status };
}

async function setUp(mode: Parameters<typeof finishSetup>[1] | 'not yet') {
  const { store } = await openTestStore();
  if (mode !== 'not yet') await finishSetup(store, mode);
  return { store, secrets: new MemorySecretStore(), fetch: noNetwork };
}

describe('prepareRecoveryKey (ADR-0036)', () => {
  it('makes the key once on a PC on its own, to show once', async () => {
    const deps = await setUp('standalone');

    expect(await prepareRecoveryKey({ ...deps, hub: hubTurned(false) })).toBe('show_once');
    const key = await loadRecoveryKey(deps.secrets);
    await prepareRecoveryKey({ ...deps, hub: hubTurned(false) });
    expect(await loadRecoveryKey(deps.secrets)).toBe(key);
  });

  it('makes one on a PC set up before the wizard existed, with no server or hub', async () => {
    const deps = await setUp(null);

    expect(await prepareRecoveryKey({ ...deps, hub: hubTurned(false) })).toBe('show_once');
  });

  it('makes none while the wizard is open: setup decides first', async () => {
    const deps = await setUp('not yet');

    expect(await prepareRecoveryKey({ ...deps, hub: hubTurned(false) })).toBe('none');
  });

  it('makes none on a PC waiting to pair: pairing gives it the hub’s', async () => {
    const connect = await setUp('connect');
    const withAddress = await setUp(null);
    await saveServerUrls(withAddress.store, ['https://cloud.example.org'], false);
    const withHub = await setUp('hub');

    expect(await prepareRecoveryKey({ ...connect, hub: hubTurned(false) })).toBe('none');
    expect(await prepareRecoveryKey({ ...withAddress, hub: hubTurned(false) })).toBe('none');
    expect(await prepareRecoveryKey({ ...withHub, hub: hubTurned(true) })).toBe('none');
    expect(await loadRecoveryKey(connect.secrets)).toBeNull();
  });
});
