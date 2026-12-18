import { devices, pairingCodes, recoveryKeyCopies, serverMeta } from '@avchetan/db/pg';
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { AppError, createMonotonicClock, type HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import {
  checkRecoveryKeyWithHub,
  loadAllRecoveryKeys,
  loadRecoveryKey,
  loadRecoveryState,
  makeNewRecoveryKey,
  newRecoveryKey,
  RECOVERY_KEY_SECRET,
  type RecoveryKey,
  recoveryKeyBytes,
  recoveryRecipientOf,
  removeHubDevice,
} from '@avchetan/sync';
import { decodeKey, encodeKey, newKeyPair, sealRecoveryCopy } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import {
  createPairingCode,
  pairDevice,
  registerServerDevice,
  removeDevice,
  serverDeviceIdOf,
} from './device-keys';
import {
  deleteRecoveryCopy,
  listRecoveryKeyDevices,
  loadRecoveryCopy,
  replaceRecoveryKey,
} from './recovery-key';
import { pairStore, SETUP_SECRET, trustDevice } from './test-devices';

const hubKey = newKeyPair();
const URL = 'https://hub.test';
const START = '2026-12-17T10:00:00.000Z';

let database: ServerDatabase;
let identity: ServerIdentity;
let serverFetch: HttpFetch;
const clock = createMonotonicClock({ source: () => Date.parse(START) });

beforeEach(async () => {
  database = await openTestDatabase();
  await database.migrate(() => clock.now());
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
  const app = createApp({
    db: database.db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    nowMs: () => Date.parse(START),
    pairing: { urls: () => [URL] },
  });
  serverFetch = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));
});

afterEach(() => database.close());

type Device = { store: ClientStore; secrets: MemorySecretStore; fetch: HttpFetch };

/** An app paired with the test hub, holding `key` as its recovery key. */
async function device(
  platform: 'windows' | 'android',
  key: RecoveryKey | null,
  fetch: HttpFetch = (input, init) => serverFetch(input, init),
): Promise<Device> {
  const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
  const secrets = new MemorySecretStore();
  await pairStore({ db: database.db, serverId: identity.serverId, hubKey }, store, secrets, {
    urls: [URL],
    platform,
  });
  if (key) await secrets.set(RECOVERY_KEY_SECRET, key);
  return { store, secrets, fetch };
}

const recipientOnHub = async () =>
  (await database.db.select().from(serverMeta))[0]?.recoveryRecipient ?? null;
const copiesOnHub = () => database.db.select().from(recoveryKeyCopies);

describe('a new recovery key reaches every device through the hub (ADR-0037)', () => {
  it('the PC makes it, and a phone takes its copy at its next check', async () => {
    const old = newRecoveryKey();
    const pc = await device('windows', old);
    const phone = await device('android', old);
    expect(await checkRecoveryKeyWithHub(pc)).toBe('show_once');

    const made = await makeNewRecoveryKey(pc);

    expect(made).not.toBe(old);
    expect(await recipientOnHub()).toBe(recoveryRecipientOf(made));
    // The PC shows it once; its own copy is gone, the phone's waits.
    expect(await loadRecoveryState(pc)).toBe('show_once');
    expect(await loadAllRecoveryKeys(pc.secrets)).toEqual([made, old]);
    expect((await copiesOnHub()).map((row) => row.deviceId)).toEqual([phone.store.deviceId]);

    expect(await checkRecoveryKeyWithHub(phone)).toBe('ready');
    expect(await loadAllRecoveryKeys(phone.secrets)).toEqual([made, old]);
    expect(await copiesOnHub()).toEqual([]);
  });

  it('a key the hub makes itself is never taken: the devices ask for it, as before', async () => {
    const old = newRecoveryKey();
    const pc = await device('windows', old);
    const phone = await device('android', old);
    await checkRecoveryKeyWithHub(pc);
    // A dishonest hub knows every device's public key, but not the recovery key: it seals a key
    // of its own to each device, with a proof made from a key it guessed.
    const its = newRecoveryKey();
    const { devices: listed } = await listRecoveryKeyDevices(database.db, pc.store.deviceId);
    await replaceRecoveryKey(
      { db: database.db, serverId: identity.serverId, now: START },
      pc.store.deviceId,
      {
        recipient: recoveryRecipientOf(its),
        copies: listed.map(({ deviceId, publicKey }) => ({
          deviceId,
          copy: sealRecoveryCopy(
            recoveryKeyBytes(its),
            decodeKey(publicKey) as Uint8Array,
            { serverId: identity.serverId, deviceId, recipient: recoveryRecipientOf(its) },
            recoveryKeyBytes(newRecoveryKey()),
          ),
        })),
      },
    );

    expect(await checkRecoveryKeyWithHub(phone)).toBe('enter_key');
    expect(await checkRecoveryKeyWithHub(pc)).toBe('enter_key');
    expect(await loadAllRecoveryKeys(phone.secrets)).toEqual([old]);
  });

  it('asks for the key, as before, when a device has no copy', async () => {
    const old = newRecoveryKey();
    const pc = await device('windows', old);
    await checkRecoveryKeyWithHub(pc);
    await makeNewRecoveryKey(pc);
    // Paired after the key was made, from before it had one: nothing waits for it.
    const late = await device('android', null);

    expect(await checkRecoveryKeyWithHub(late)).toBe('enter_key');
  });

  it('gives a removed device nothing', async () => {
    const old = newRecoveryKey();
    const pc = await device('windows', old);
    const lost = await device('android', old);
    await checkRecoveryKeyWithHub(pc);
    await removeHubDevice(pc, lost.store.deviceId);

    await makeNewRecoveryKey(pc);

    expect(await copiesOnHub()).toEqual([]);
  });

  it('lists the devices again when one paired meanwhile, and leaves none out', async () => {
    const old = newRecoveryKey();
    let joined: string | null = null;
    // A phone pairs between the PC listing the devices and sending the copies, once.
    const racing: HttpFetch = async (input, init) => {
      if (!joined && String(input).endsWith('/v2/recovery-key')) {
        joined = crypto.randomUUID();
        await trustDevice(database.db, {
          id: joined,
          publicKey: newKeyPair().publicKey,
          platform: 'android',
        });
      }
      return serverFetch(input, init);
    };
    const pc = await device('windows', old, racing);
    await checkRecoveryKeyWithHub(pc);

    await makeNewRecoveryKey(pc);

    expect((await copiesOnHub()).map((row) => row.deviceId)).toEqual([joined]);
  });

  it('takes the PC’s own copy at the next start if the reply was lost, and shows it once', async () => {
    const old = newRecoveryKey();
    let lost = false;
    // The hub takes the new key, but the PC never hears back (it stopped, or the network did).
    const dropsReply: HttpFetch = async (input, init) => {
      const reply = await serverFetch(input, init);
      if (String(input).endsWith('/v2/recovery-key')) {
        lost = true;
        throw new TypeError('network lost');
      }
      return reply;
    };
    const pc = await device('windows', old, dropsReply);
    await checkRecoveryKeyWithHub(pc);

    await expect(makeNewRecoveryKey(pc)).rejects.toThrow();
    expect(lost).toBe(true);
    expect(await loadRecoveryKey(pc.secrets)).toBe(old);

    // Nobody saw the key yet: it is shown once, as if the reply had come.
    expect(await checkRecoveryKeyWithHub(pc)).toBe('show_once');
    const taken = await loadRecoveryKey(pc.secrets);
    expect(taken && recoveryRecipientOf(taken)).toBe(await recipientOnHub());
    expect(await loadAllRecoveryKeys(pc.secrets)).toEqual([taken, old]);
    expect(await copiesOnHub()).toEqual([]);
  });
});

describe('the hub’s side (ADR-0037)', () => {
  const PC = '0192a000-0000-7000-8000-0000000000a1';
  const PHONE = '0192a000-0000-7000-8000-0000000000b1';
  const OLD_PHONE = '0192a000-0000-7000-8000-0000000000b2';
  const pcKey = newKeyPair();
  const phoneKey = newKeyPair();
  const deps = () => ({ db: database.db, serverId: identity.serverId, now: START });

  beforeEach(async () => {
    await trustDevice(database.db, { id: PC, publicKey: pcKey.publicKey, platform: 'windows' });
    await trustDevice(database.db, {
      id: PHONE,
      publicKey: phoneKey.publicKey,
      platform: 'android',
    });
    // From before v0.6.0, never paired again: it has no key to seal to.
    await database.db.insert(devices).values({
      id: OLD_PHONE,
      name: 'Old',
      platform: 'android',
      extractionMode: 'self',
      createdAt: START,
    });
    await registerServerDevice(
      { db: database.db, clock },
      { deviceId: serverDeviceIdOf(identity.serverId), publicKey: newKeyPair().publicKey },
    );
  });

  const sealFor = (deviceId: string, devicePublic: Uint8Array, key: RecoveryKey) => ({
    deviceId,
    copy: sealRecoveryCopy(
      new Uint8Array(32).fill(9),
      devicePublic,
      { serverId: identity.serverId, deviceId, recipient: recoveryRecipientOf(key) },
      new Uint8Array(32).fill(8),
    ),
  });
  const everyCopy = (key: RecoveryKey) => [
    sealFor(PC, pcKey.publicKey, key),
    sealFor(PHONE, phoneKey.publicKey, key),
  ];
  const codeOf = async (error: Promise<unknown>) =>
    error.then(
      () => null,
      (thrown: unknown) => (thrown instanceof AppError ? thrown.code : String(thrown)),
    );

  it('lists every paired device with its key: the PC too, never the server or an old device', async () => {
    const { devices: listed } = await listRecoveryKeyDevices(database.db, PC);

    expect(listed).toEqual(
      [
        { deviceId: PC, publicKey: encodeKey(pcKey.publicKey) },
        { deviceId: PHONE, publicKey: encodeKey(phoneKey.publicKey) },
      ].sort((a, b) => a.deviceId.localeCompare(b.deviceId)),
    );
  });

  it('lets only a paired PC make a new key', async () => {
    const key = newRecoveryKey();

    expect(await codeOf(listRecoveryKeyDevices(database.db, PHONE))).toBe(
      'recovery_key_not_allowed',
    );
    expect(
      await codeOf(
        replaceRecoveryKey(deps(), PHONE, {
          recipient: recoveryRecipientOf(key),
          copies: everyCopy(key),
        }),
      ),
    ).toBe('recovery_key_not_allowed');
    expect(await recipientOnHub()).toBeNull();
  });

  it('refuses copies that leave a device out, add one, or name one twice, and changes nothing', async () => {
    const key = newRecoveryKey();
    const recipient = recoveryRecipientOf(key);
    const [pcCopy, phoneCopy] = everyCopy(key);
    if (!pcCopy || !phoneCopy) throw new Error('two copies');
    const stranger = sealFor(crypto.randomUUID(), newKeyPair().publicKey, key);

    for (const copies of [
      [pcCopy],
      [pcCopy, phoneCopy, stranger],
      [pcCopy, pcCopy],
      [pcCopy, phoneCopy, phoneCopy],
    ]) {
      expect(await codeOf(replaceRecoveryKey(deps(), PC, { recipient, copies }))).toBe(
        'recovery_key_devices_changed',
      );
    }
    expect(await recipientOnHub()).toBeNull();
    expect(await copiesOnHub()).toEqual([]);
  });

  it('replaces the key and older copies, and voids unused pairing codes, in one go', async () => {
    const first = newRecoveryKey();
    const second = newRecoveryKey();
    const unused = await createPairingCode({ db: database.db, clock }, PC);
    await replaceRecoveryKey(deps(), PC, {
      recipient: recoveryRecipientOf(first),
      copies: everyCopy(first),
    });

    await replaceRecoveryKey(deps(), PC, {
      recipient: recoveryRecipientOf(second),
      copies: everyCopy(second),
    });

    expect(await recipientOnHub()).toBe(recoveryRecipientOf(second));
    const copies = await copiesOnHub();
    expect(copies.map((row) => row.recipient)).toEqual([
      recoveryRecipientOf(second),
      recoveryRecipientOf(second),
    ]);
    expect(unused.code).toBeTruthy();
    expect(await database.db.select().from(pairingCodes)).toEqual([]);
  });

  it('hands a device only its own copy, for the hub’s key, until it says it took it', async () => {
    const key = newRecoveryKey();
    const recipient = recoveryRecipientOf(key);
    const copies = everyCopy(key);
    await replaceRecoveryKey(deps(), PC, { recipient, copies });

    const phone = await loadRecoveryCopy(database.db, identity.serverId, PHONE);
    expect(phone).toEqual({ recipient, copy: copies[1]?.copy });
    expect(await loadRecoveryCopy(database.db, identity.serverId, OLD_PHONE)).toEqual({
      recipient,
      copy: null,
    });

    // Another key's public half takes nothing away.
    expect(
      await deleteRecoveryCopy(database.db, PHONE, recoveryRecipientOf(newRecoveryKey())),
    ).toBe(false);
    expect(await deleteRecoveryCopy(database.db, PHONE, recipient)).toBe(true);
    expect((await loadRecoveryCopy(database.db, identity.serverId, PHONE)).copy).toBeNull();
  });

  it('hands out no copy made for an older key', async () => {
    const key = newRecoveryKey();
    await replaceRecoveryKey(deps(), PC, {
      recipient: recoveryRecipientOf(key),
      copies: everyCopy(key),
    });
    const other = recoveryRecipientOf(newRecoveryKey());
    await database.db.update(serverMeta).set({ recoveryRecipient: other });

    expect(await loadRecoveryCopy(database.db, identity.serverId, PHONE)).toEqual({
      recipient: other,
      copy: null,
    });
  });

  it('drops a copy when its device pairs again with a new key, not with the same key', async () => {
    const key = newRecoveryKey();
    await replaceRecoveryKey(deps(), PC, {
      recipient: recoveryRecipientOf(key),
      copies: everyCopy(key),
    });
    const pairing = {
      db: database.db,
      clock,
      serverId: identity.serverId,
      hubSecretKey: hubKey.secretKey,
      setupSecretHash: identity.tokenHash,
    };
    const again = (publicKey: Uint8Array) =>
      pairDevice(pairing, {
        credential: { kind: 'setup_secret', secret: SETUP_SECRET },
        deviceId: PC,
        publicKey: encodeKey(publicKey),
        name: 'PC',
        platform: 'windows',
        extractionMode: 'self',
      });

    // The PC running the hub pairs with it again at every start, with the key it has.
    await again(pcKey.publicKey);
    expect((await copiesOnHub()).map((row) => row.deviceId).sort()).toEqual([PC, PHONE].sort());

    await again(newKeyPair().publicKey);
    expect((await copiesOnHub()).map((row) => row.deviceId)).toEqual([PHONE]);
  });

  it('drops a removed device’s copy', async () => {
    const key = newRecoveryKey();
    await replaceRecoveryKey(deps(), PC, {
      recipient: recoveryRecipientOf(key),
      copies: everyCopy(key),
    });

    await removeDevice({ db: database.db, clock }, PC, PHONE);

    expect((await copiesOnHub()).map((row) => row.deviceId)).toEqual([PC]);
    expect(await database.db.select().from(devices).where(eq(devices.id, PHONE))).toHaveLength(1);
  });
});
