import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEVICE_KEY_SECRET,
  isPaired,
  loadCredentials,
  loadServerUrls,
  PROTOCOL_1_TOKEN_SECRET,
} from './config';
import type { SyncDevice } from './engine';
import {
  buildPairingLink,
  checkRecoveryKeyWithHub,
  pairWithLink,
  pairWithOwnHub,
  pairWithSetupSecret,
  parsePairingLink,
} from './pairing';
import {
  decodeKey,
  newTransferKey,
  pairAgainProofMatches,
  publicKeyOf,
  sealRecoveryKey,
} from './protocol';
import {
  newRecoveryKey,
  type RecoveryKey,
  recoveryKeyBytes,
  recoveryRecipientOf,
} from './recovery/recovery-key';
import {
  enterRecoveryKey,
  loadAllRecoveryKeys,
  loadRecoveryKey,
  loadRecoveryState,
  RECOVERY_KEY_SECRET,
} from './recovery/recovery-store';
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
function network(
  answering: Record<string, FakeHub>,
  recovery: { recipient: string | null; sealed?: string | null } = { recipient: null },
) {
  const paired: OpenedRequest[] = [];
  const fetch: HttpFetch = async (input, init) => {
    const url = new URL(String(input));
    const hub = Object.entries(answering).find(([base]) => String(input).startsWith(base))?.[1];
    if (!hub) throw new TypeError('fetch failed');
    if (url.pathname === '/v2/health') return plainJson(200, hub.health(url));
    const opened = hub.open(url, init);
    if (!opened)
      return plainJson(401, { error: { code: 'unauthorized', message: 'x', requestId: 'r' } });
    if (opened.route === '/recovery-recipient') {
      // The first device's public half stays, as on the real hub.
      recovery.recipient ??= (opened.body as { recipient: string }).recipient;
      return hub.reply(opened, 200, { recipient: recovery.recipient });
    }
    if (opened.route === '/pairing') {
      return hub.reply(opened, 200, {
        serverId: SERVER,
        urls: [HOME],
        recoveryRecipient: recovery.recipient,
      });
    }
    paired.push(opened);
    const sealedRecoveryKey = recovery.sealed ?? null;
    recovery.sealed = null;
    return hub.reply(opened, 200, {
      deviceId: opened.deviceId,
      serverTime: '2026-10-26T10:00:00.000Z',
      recoveryRecipient: recovery.recipient,
      sealedRecoveryKey,
    });
  };
  return { fetch, paired, recovery };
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

  it('pairing again with the same hub proves the key it replaces (Day 16)', async () => {
    const { fetch, paired } = network({ [HOME]: hub });
    await pairWithLink(deps(fetch), link);
    const before = (await loadCredentials(store, secrets)) as { secretKey: Uint8Array };

    await pairWithLink(deps(fetch), link);

    const proof =
      (paired[1]?.body as { previousKeyProof?: string } | undefined)?.previousKeyProof ?? '';
    const ids = { serverId: SERVER, deviceId: store.deviceId };
    const newPublic = hub.keyOf(store.deviceId) as Uint8Array;
    expect(
      pairAgainProofMatches(
        hub.keyPair.secretKey,
        publicKeyOf(before.secretKey),
        ids,
        newPublic,
        proof,
      ),
    ).toBe(true);
  });

  it('forgets the sync token a v0.5 device kept, which can still be a server’s setup secret', async () => {
    await secrets.set(PROTOCOL_1_TOKEN_SECRET, 'made-up-v05-token');

    await pairWithLink(deps(network({ [HOME]: hub }).fetch), link);

    expect(await secrets.get(PROTOCOL_1_TOKEN_SECRET)).toBeNull();
  });

  it('asks before moving to another hub, and sends it no proof of the old key', async () => {
    const { fetch, paired } = network({ [HOME]: hub });
    await pairWithLink(deps(fetch), link);
    const other = new FakeHub(OTHER);
    const otherLink = buildPairingLink({
      serverId: OTHER,
      urls: [HOME],
      hubPublicKey: other.hubPublicKey,
      code: CODE,
    });
    const second = network({ [HOME]: other });

    await expect(pairWithLink(deps(second.fetch), otherLink)).rejects.toMatchObject({
      code: 'pairing_other_hub',
    });
    expect(second.paired).toHaveLength(0);
    expect(await store.sync.getState('expected_server_id')).toBe(SERVER);

    // Only once the person agreed.
    await pairWithLink(deps(second.fetch), otherLink, { otherHub: true });

    expect(paired).toHaveLength(1);
    expect(second.paired[0]?.body).not.toHaveProperty('previousKeyProof');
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

describe('the recovery key through pairing (ADR-0036)', () => {
  const TRANSFER = newTransferKey();

  it('carries the key after # in the code, and reads it back', () => {
    const withKey = buildPairingLink({ ...parsePairingLink(link), transferKey: TRANSFER });

    expect(withKey).toMatch(new RegExp(`#${TRANSFER}$`));
    expect(parsePairingLink(withKey).transferKey).toBe(TRANSFER);
    expect(parsePairingLink(link).transferKey).toBeUndefined();
  });

  it('a code with a damaged transfer key still pairs; the key is typed in after', () => {
    expect(parsePairingLink(`${link}#not-a-key`)).toMatchObject({ code: CODE });
    expect(parsePairingLink(`${link}#not-a-key`).transferKey).toBeUndefined();
  });

  it('a device pairing with a hub that has no key makes it, sets it, and shows it once', async () => {
    const net = network({ [HOME]: hub });

    const { recovery } = await pairWithLink(deps(net.fetch), link);

    const key = await loadRecoveryKey(secrets);
    expect(key).not.toBeNull();
    expect(net.recovery.recipient).toBe(recoveryRecipientOf(key as RecoveryKey));
    expect(recovery).toBe('show_once');
  });

  it('takes the key the PC sealed for it, which the person saved already', async () => {
    const theirs = newRecoveryKey();
    const net = network(
      { [HOME]: hub },
      {
        recipient: recoveryRecipientOf(theirs),
        sealed: sealRecoveryKey(recoveryKeyBytes(theirs), TRANSFER, SERVER),
      },
    );
    const withKey = buildPairingLink({ ...parsePairingLink(link), transferKey: TRANSFER });

    const { recovery } = await pairWithLink(deps(net.fetch), withKey);

    expect(await loadRecoveryKey(secrets)).toBe(theirs);
    expect(recovery).toBe('ready');
  });

  it('keeps its own older key, for its older backups, when it takes the hub’s', async () => {
    const own = newRecoveryKey();
    await secrets.set(RECOVERY_KEY_SECRET, own);
    const theirs = newRecoveryKey();
    const net = network(
      { [HOME]: hub },
      {
        recipient: recoveryRecipientOf(theirs),
        sealed: sealRecoveryKey(recoveryKeyBytes(theirs), TRANSFER, SERVER),
      },
    );

    await pairWithLink(
      deps(net.fetch),
      buildPairingLink({ ...parsePairingLink(link), transferKey: TRANSFER }),
    );

    expect(await loadAllRecoveryKeys(secrets)).toEqual([theirs, own]);
  });

  it('asks for the key when the hub has one and the code didn’t carry it', async () => {
    const theirs = newRecoveryKey();
    const net = network({ [HOME]: hub }, { recipient: recoveryRecipientOf(theirs) });

    const { recovery } = await pairWithLink(deps(net.fetch), link);

    expect(recovery).toBe('enter_key');
    expect(await loadRecoveryKey(secrets)).toBeNull();
    // A wrong key is refused; the hub's is kept as already saved.
    await expect(enterRecoveryKey({ store, secrets }, newRecoveryKey())).rejects.toMatchObject({
      code: 'recovery_key_wrong',
    });
    await enterRecoveryKey({ store, secrets }, theirs.toLowerCase());
    expect(await loadRecoveryState({ store, secrets })).toBe('ready');
  });

  it('a device that came second to an empty hub learns the first one’s key', async () => {
    const first = recoveryRecipientOf(newRecoveryKey());
    // Another device sets its key between this pairing's answer and this device's own claim.
    const net = network({ [HOME]: hub });
    const fetch: HttpFetch = async (input, init) => {
      if (String(input).endsWith('/v2/recovery-recipient')) net.recovery.recipient ??= first;
      return net.fetch(input, init);
    };

    const { recovery } = await pairWithLink(deps(fetch), link);

    expect(recovery).toBe('enter_key');
    expect(await store.sync.getState('recovery_recipient')).toBe(first);
  });

  it('a paired device checks at start, and sets its key on a hub that has none', async () => {
    const net = network({ [HOME]: hub });
    await pairWithLink(deps(net.fetch), link);
    net.recovery.recipient = null;

    expect(await checkRecoveryKeyWithHub(deps(net.fetch))).toBe('show_once');
    expect(net.recovery.recipient).toBe(
      recoveryRecipientOf((await loadRecoveryKey(secrets)) as RecoveryKey),
    );
  });
});
