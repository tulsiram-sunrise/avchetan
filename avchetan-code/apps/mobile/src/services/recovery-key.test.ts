import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { loadRecoveryKey, saveServerUrls } from '@avchetan/sync';
import { describe, expect, it } from 'vitest';
import { finishSetup } from './first-run';
import { prepareRecoveryKey } from './recovery-key';

const noNetwork: HttpFetch = async () => {
  throw new TypeError('fetch failed');
};

async function setUp(mode: Parameters<typeof finishSetup>[1] | 'not yet') {
  const { store } = await openTestStore();
  if (mode !== 'not yet') await finishSetup(store, mode);
  return { store, secrets: new MemorySecretStore(), fetch: noNetwork };
}

describe('prepareRecoveryKey on the phone (ADR-0036)', () => {
  it('makes the key once on a phone on its own, to show once', async () => {
    const deps = await setUp('standalone');

    expect(await prepareRecoveryKey(deps)).toBe('show_once');
    const key = await loadRecoveryKey(deps.secrets);
    await prepareRecoveryKey(deps);
    expect(await loadRecoveryKey(deps.secrets)).toBe(key);
  });

  it('makes none in the wizard or while waiting to pair with a hub', async () => {
    const wizard = await setUp('not yet');
    const connect = await setUp('connect');
    const fromV05 = await setUp(null);
    await saveServerUrls(fromV05.store, ['http://192.168.1.5:8787'], true);

    expect(await prepareRecoveryKey(wizard)).toBe('none');
    expect(await prepareRecoveryKey(connect)).toBe('none');
    expect(await prepareRecoveryKey(fromV05)).toBe('none');
  });
});
