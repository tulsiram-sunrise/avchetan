import { openTestStore } from '@avchetan/db/testing';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { saveConnection } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import { FakeHub } from '@avchetan/sync/testing';
import { describe, expect, it, vi } from 'vitest';
import { findMyPc, findText, LISTEN_MS, type NearbyRadio } from './find-my-pc';

async function search(over: Partial<NearbyRadio> = {}) {
  const { store } = await openTestStore();
  const secrets = new MemorySecretStore();
  const hub = new FakeHub('0192a000-0000-7000-8000-00000000aaaa');
  await saveConnection(store, secrets, {
    urls: ['http://192.168.1.5:8787'],
    trustLocalNetwork: true,
    serverId: hub.serverId,
    hubPublicKey: hub.hubPublicKey,
    deviceSecretKey: newKeyPair().secretKey,
  });
  const listen = vi.fn<NearbyRadio['listen']>(async () => []);
  const radio = { isOn: () => true, allow: async () => true, listen, ...over };
  return { listen, find: () => findMyPc({ store, secrets, fetch: vi.fn(), radio }) };
}

describe('findMyPc', () => {
  it('listens once, for ten seconds at most', async () => {
    const { listen, find } = await search();
    expect(await find()).toEqual({ state: 'nothing' });
    expect(listen).toHaveBeenCalledOnce();
    expect(listen).toHaveBeenCalledWith(0xffff, expect.any(Array), LISTEN_MS);
  });

  it('doesn’t listen without the permission or with Bluetooth off', async () => {
    const refused = await search({ allow: async () => false });
    await expect(refused.find()).rejects.toMatchObject({ code: 'nearby_not_allowed' });
    const off = await search({ isOn: () => false });
    await expect(off.find()).rejects.toMatchObject({ code: 'phone_bluetooth_off' });
    expect([refused.listen, off.listen].every((listen) => listen.mock.calls.length === 0)).toBe(
      true,
    );
  });

  it('says when Android refuses the search', async () => {
    const { find } = await search({
      listen: async () => {
        throw new Error('ERR_NEARBY_SEARCH');
      },
    });
    await expect(find()).rejects.toMatchObject({ code: 'nearby_search_failed' });
  });

  it('says what to do after each result', () => {
    expect(findText({ state: 'found' }).help).toBeNull();
    expect(findText({ state: 'nothing' }).text).toContain('Show this PC to my phone');
    expect(findText({ state: 'unreachable' }).text).toContain('doesn’t let your phone reach it');
    expect(findText({ state: 'untrusted', url: 'http://10.0.0.5:8787' }).text).toContain(
      'http://10.0.0.5:8787',
    );
  });
});
