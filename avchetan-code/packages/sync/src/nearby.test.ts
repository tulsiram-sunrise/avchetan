import { openTestStore } from '@avchetan/db/testing';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { saveConnection } from './config';
import { loadLearned } from './find-server';
import {
  findHubNearby,
  hubBroadcasts,
  NEARBY_BYTES,
  nearbyPayload,
  nearbyPrefixes,
  readNearby,
} from './nearby';
import { newKeyPair } from './protocol';
import { FakeHub, plainJson } from './testing';

const MIN = 60_000;
const NOW = Date.parse('2026-12-27T10:07:00.000Z');
const hubPublicKey = newKeyPair().publicKey;

function made(over: { address?: string; port?: number; nowMs?: number } = {}): Uint8Array {
  const base = { hubPublicKey, address: '192.168.1.20', port: 8787, nowMs: NOW };
  const payload = nearbyPayload({ ...base, ...over });
  if (!payload) throw new Error('expected a payload');
  return payload;
}
const read = (data: Uint8Array, nowMs = NOW) => readNearby(data, { hubPublicKey, nowMs });

describe('the Bluetooth broadcast', () => {
  it('carries the address and port in 15 bytes, for this hub’s phones', () => {
    expect(made()).toHaveLength(NEARBY_BYTES);
    expect(read(made())).toBe('http://192.168.1.20:8787');
    expect(read(made({ address: '10.0.255.7', port: 65_535 }))).toBe('http://10.0.255.7:65535');
  });

  it('keeps its bytes: phones and PCs of different versions must agree on them', () => {
    const payload = nearbyPayload({
      hubPublicKey: new Uint8Array(32).fill(7),
      address: '192.168.1.20',
      port: 8787,
      nowMs: NOW,
    });
    expect([...(payload ?? [])]).toMatchInlineSnapshot(`
      [
        1,
        95,
        45,
        195,
        118,
        165,
        216,
        18,
        213,
        192,
        168,
        1,
        20,
        34,
        83,
      ]
    `);
  });

  it('is nothing to a phone of another hub', () => {
    const other = { hubPublicKey: newKeyPair().publicKey, nowMs: NOW };
    expect(readNearby(made(), other)).toBeNull();
  });

  it('changes its tag every 15 minutes, and still reads one window away', () => {
    expect(made({ nowMs: NOW + 7 * MIN })).toEqual(made());
    expect(made({ nowMs: NOW + 8 * MIN })).not.toEqual(made());
    expect(read(made(), NOW + 15 * MIN)).not.toBeNull();
    expect(read(made(), NOW - 15 * MIN)).not.toBeNull();
    expect(read(made(), NOW + 30 * MIN)).toBeNull();
  });

  it('sends and takes local addresses only', () => {
    for (const address of ['8.8.8.8', '100.95.1.2', '127.0.0.1', 'my-pc.local']) {
      expect(nearbyPayload({ hubPublicKey, address, port: 8787, nowMs: NOW }), address).toBeNull();
    }
    const elsewhere = made();
    elsewhere.set([8, 8, 8, 8], 9);
    expect(read(elsewhere)).toBeNull();
  });

  it('ignores another version, another length and port 0', () => {
    const newer = made();
    newer[0] = 2;
    expect(read(newer)).toBeNull();
    expect(read(made().slice(0, 14))).toBeNull();
    expect(read(Uint8Array.from([...made(), 0]))).toBeNull();
    expect(read(made({ port: 0 }))).toBeNull();
  });
});

describe('hubBroadcasts', () => {
  it('asks the hub where it is, and leaves out Tailscale and names', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const server = new FakeHub('0192a000-0000-7000-8000-00000000aaaa');
    const device = newKeyPair();
    server.trust(store.deviceId, device.publicKey);
    await saveConnection(store, secrets, {
      urls: ['http://127.0.0.1:8787'],
      trustLocalNetwork: false,
      serverId: server.serverId,
      hubPublicKey: server.hubPublicKey,
      deviceSecretKey: device.secretKey,
    });
    const urls = [
      'http://192.168.1.20:8787',
      'http://100.95.1.2:8787',
      'http://10.0.0.5:8787',
      'https://hub.example.com',
    ];
    const fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/health') return plainJson(200, server.health(url));
      const opened = server.open(url, init);
      if (opened?.route !== '/pairing') throw new TypeError('fetch failed');
      const reply = { serverId: server.serverId, urls, recoveryRecipient: null };
      return server.reply(opened, 200, reply);
    };

    const { addresses, payloads } = await hubBroadcasts({ store, secrets, fetch });

    expect(addresses).toEqual(['192.168.1.20:8787', '10.0.0.5:8787']);
    const key = { hubPublicKey: server.keyPair.publicKey, nowMs: Date.parse(store.clock.now()) };
    expect(payloads.map((payload) => readNearby(payload, key))).toEqual([
      'http://192.168.1.20:8787',
      'http://10.0.0.5:8787',
    ]);
  });
});

describe('findHubNearby', () => {
  /** A phone that saved `saved`; the hub answers only at `answers`. */
  async function phone(saved: string[], answers: string) {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const server = new FakeHub('0192a000-0000-7000-8000-00000000aaaa');
    await saveConnection(store, secrets, {
      urls: saved,
      trustLocalNetwork: true,
      serverId: server.serverId,
      hubPublicKey: server.hubPublicKey,
      deviceSecretKey: newKeyPair().secretKey,
    });
    const asked: string[] = [];
    const fetch = async (input: string | URL | Request) => {
      const url = new URL(String(input));
      asked.push(url.host);
      if (url.host !== answers) throw new TypeError('Network request failed');
      return plainJson(200, server.health(url));
    };
    const heardAt = (address: string, key = server.keyPair.publicKey) => {
      const nowMs = Date.parse(store.clock.now());
      return nearbyPayload({ hubPublicKey: key, address, port: 8787, nowMs }) as Uint8Array;
    };
    const find = (...heard: Uint8Array[]) =>
      findHubNearby({ store, secrets, fetch }, async (prefixes) =>
        // As Android's filter does.
        heard.filter((data) => prefixes.some((p) => p.every((byte, i) => byte === data[i]))),
      );
    return { store, find, heardAt, asked };
  }
  const HOME = 'http://192.168.1.5:8787';

  it('finds the hub at an address it heard, and remembers it', async () => {
    const { store, find, heardAt } = await phone([HOME], '10.0.0.5:8787');
    expect(await find(heardAt('172.16.3.3'), heardAt('10.0.0.5'))).toEqual({ state: 'found' });
    expect((await loadLearned(store))?.urls).toEqual(['http://10.0.0.5:8787']);
  });

  it('says when the PC was heard but can’t be reached, and remembers nothing', async () => {
    const { store, find, heardAt } = await phone([HOME], 'nowhere');
    expect(await find(heardAt('10.0.0.5'))).toEqual({ state: 'unreachable' });
    expect(await loadLearned(store)).toBeNull();
  });

  it('hears nothing of another hub, and asks no address', async () => {
    const { find, heardAt, asked } = await phone([HOME], '10.0.0.5:8787');
    expect(await find()).toEqual({ state: 'nothing' });
    expect(await find(heardAt('10.0.0.5', newKeyPair().publicKey))).toEqual({ state: 'nothing' });
    expect(asked).toEqual([]);
  });

  it('tries a saved address again', async () => {
    const { find, heardAt } = await phone([HOME], '192.168.1.5:8787');
    expect(await find(heardAt('192.168.1.5'))).toEqual({ state: 'found' });
  });

  it('asks before using a home address on a phone that only uses Tailscale', async () => {
    const { find, heardAt, asked } = await phone(['http://100.95.1.2:8787'], '10.0.0.5:8787');
    expect(await find(heardAt('10.0.0.5'))).toEqual({
      state: 'untrusted',
      url: 'http://10.0.0.5:8787',
    });
    expect(asked).toEqual([]);
  });

  it('listens for three time windows, by the first nine bytes', () => {
    const prefixes = nearbyPrefixes(hubPublicKey, NOW);
    expect(prefixes).toHaveLength(3);
    expect(prefixes[0]).toEqual(made().slice(0, 9));
  });
});
