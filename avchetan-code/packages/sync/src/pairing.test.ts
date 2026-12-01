import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEVICE_KEY_SECRET, isPaired, loadCredentials, loadServerUrls } from './config';
import type { SyncDevice } from './engine';
import {
  buildPairingLink,
  pairWithLink,
  pairWithOwnHub,
  pairWithSetupSecret,
  parsePairingLink,
} from './pairing';
import { decodeKey, publicKeyOf } from './protocol';
import { FakeHub, type OpenedRequest, plainJson } from './testing';

const SERVER = '0192a000-0000-7000-8000-0000000000aa';
const OTHER = '0192a000-0000-7000-8000-0000000000bb';
const CODE = 'a-one-time-pairing-code';
const HOME = 'http://192.168.1.5:8787';
const VIRTUAL = 'http://192.168.56.1:8787';
const AWAY = 'http://100.101.102.103:8787';
const DEVICE: SyncDevice = { name: 'Phone', platform: 'android', extractionMode: 'self' };

/**
 * A network where only the given addresses answer, each as the given hub; `paired` records what
 * reached `/v2/pair`, opened.
 */
function network(answering: Record<string, FakeHub>) {
  const paired: OpenedRequest[] = [];
  const fetch: HttpFetch = async (input, init) => {
    const url = new URL(String(input));
    const hub = Object.entries(answering).find(([base]) => String(input).startsWith(base))?.[1];
    if (!hub) throw new TypeError('fetch failed');
    if (url.pathname === '/v2/health') return plainJson(200, hub.health(url));
    const opened = hub.open(url, init);
    if (!opened)
      return plainJson(401, { error: { code: 'unauthorized', message: 'x', requestId: 'r' } });
    paired.push(opened);
    return hub.reply(opened, 200, {
      deviceId: opened.deviceId,
      serverTime: '2026-10-26T10:00:00.000Z',
    });
  };
  return { fetch, paired };
}

let store: ClientStore;
let secrets: MemorySecretStore;
let hub: FakeHub;
let link: string;

beforeEach(async () => {
  ({ store } = await openTestStore());
  secrets = new MemorySecretStore();
  hub = new FakeHub(SERVER);
  link = buildPairingLink({
    serverId: SERVER,
    urls: [HOME, VIRTUAL, AWAY],
    hubPublicKey: hub.hubPublicKey,
    code: CODE,
  });
});

const deps = (fetch: HttpFetch) => ({ store, secrets, fetch, device: DEVICE });

describe('pairing links', () => {
  it('reads back what was built', () => {
    expect(parsePairingLink(link)).toEqual({
      serverId: SERVER,
      urls: [HOME, VIRTUAL, AWAY],
      hubPublicKey: hub.hubPublicKey,
      code: CODE,
    });
  });

  it('reads a pasted code that a chat or mail app wrapped over lines', () => {
    const wrapped = ` ${link.slice(0, 40)}\r\n${link.slice(40, 90)} \n\t${link.slice(90)}\n`;

    expect(parsePairingLink(wrapped)).toEqual(parsePairingLink(link));
  });

  it('carries no sync token: only the hub, its key and a one-time code (ADR-0035)', () => {
    const fields = [...new URL(link).searchParams.keys()].sort();

    expect(fields).toEqual(['code', 'hub', 'server', 'urls', 'v']);
  });

  it('says a code from before v0.6.0 is outdated', () => {
    const old = `avchetan://pair?v=1&server=${SERVER}&urls=${HOME}&token=${'t'.repeat(43)}`;

    expect(() => parsePairingLink(old)).toThrow(
      expect.objectContaining({ code: 'pairing_code_outdated' }),
    );
  });

  it('says so for something that isn’t a pairing code', () => {
    expect(() => parsePairingLink('https://example.org')).toThrow(
      expect.objectContaining({ code: 'invalid_pairing_code' }),
    );
    expect(() => parsePairingLink('avchetan://pair?v=2&server=x')).toThrow(
      expect.objectContaining({ code: 'invalid_pairing_code' }),
    );
  });
});

describe('pairWithLink', () => {
  it('makes this device’s key and gives the hub only its public half, with the code', async () => {
    const { fetch, paired } = network({ [HOME]: hub });

    await pairWithLink(deps(fetch), link);

    const credentials = await loadCredentials(store, secrets);
    expect(credentials).toMatchObject({ serverId: SERVER, deviceId: store.deviceId });
    expect(paired).toHaveLength(1);
    expect(paired[0]?.body).toEqual({ ...DEVICE, credential: { kind: 'code', code: CODE } });
    // The hub keeps the public half of the key this device keeps secret.
    const secretKey = decodeKey((await secrets.get(DEVICE_KEY_SECRET)) ?? '') as Uint8Array;
    expect(hub.keyOf(store.deviceId)).toEqual(publicKeyOf(secretKey));
    expect(await store.sync.getState('hub_public_key')).toBe(hub.hubPublicKey);
  });

  it('expects the server the code names from then on', async () => {
    await store.sync.setStates({ expected_server_id: OTHER });

    await pairWithLink(deps(network({ [HOME]: hub }).fetch), link);

    expect(await store.sync.getState('expected_server_id')).toBe(SERVER);
  });

  it('keeps the addresses that reach the server, plus Tailscale for later', async () => {
    const result = await pairWithLink(deps(network({ [HOME]: hub }).fetch), link);

    expect(result.urls).toEqual([HOME, AWAY]);
    expect(await loadServerUrls(store)).toEqual([HOME, AWAY]);
  });

  it('refuses when a different server answers', async () => {
    await expect(
      pairWithLink(deps(network({ [HOME]: new FakeHub(OTHER) }).fetch), link),
    ).rejects.toMatchObject({ code: 'wrong_server' });
    expect(await loadServerUrls(store)).toEqual([]);
  });

  it('sends nothing to an address that can’t prove it holds the code’s hub key', async () => {
    const impostor = network({ [HOME]: new FakeHub(SERVER) });

    await expect(pairWithLink(deps(impostor.fetch), link)).rejects.toMatchObject({
      code: 'wrong_server',
    });
    expect(impostor.paired).toEqual([]);
    expect(await isPaired(store, secrets)).toBe(false);
  });

  it('says the hub can’t be reached when nothing answers, and saves nothing', async () => {
    await expect(pairWithLink(deps(network({}).fetch), link)).rejects.toMatchObject({
      code: 'server_unreachable',
    });
    expect(await secrets.get(DEVICE_KEY_SECRET)).toBeNull();
  });
});

describe('pairWithSetupSecret', () => {
  const PC: SyncDevice = { name: 'Laptop', platform: 'windows', extractionMode: 'self' };

  it('sends the secret only once the server proved it holds the key from its guide', async () => {
    const real = network({ [HOME]: hub });
    const options = {
      url: HOME,
      hubPublicKey: hub.hubPublicKey,
      secret: 'the-setup-secret',
      trustLocalNetwork: true,
    };

    await pairWithSetupSecret({ ...deps(real.fetch), device: PC }, options);

    expect(real.paired[0]?.body).toMatchObject({
      credential: { kind: 'setup_secret', secret: 'the-setup-secret' },
    });
    expect(await isPaired(store, secrets)).toBe(true);

    const impostor = network({ [HOME]: new FakeHub(SERVER) });
    await expect(
      pairWithSetupSecret({ ...deps(impostor.fetch), device: PC }, options),
    ).rejects.toMatchObject({ code: 'wrong_server' });
    expect(impostor.paired).toEqual([]);
  });
});

describe('pairWithOwnHub', () => {
  it('pairs only with a hub on this PC', async () => {
    const own = network({ 'http://127.0.0.1:8787': hub });

    await pairWithOwnHub(deps(own.fetch), { url: 'http://127.0.0.1:8787', secret: 's' });
    expect(await isPaired(store, secrets)).toBe(true);

    await expect(
      pairWithOwnHub(deps(network({ [HOME]: hub }).fetch), { url: HOME, secret: 's' }),
    ).rejects.toMatchObject({ code: 'insecure_server_url' });
  });
});
