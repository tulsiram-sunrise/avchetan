import { devices, pairingCodes } from '@avchetan/db/pg';
import { AppError, type Clock, createMonotonicClock } from '@avchetan/shared';
import { encodeKey, type KeyPair, newKeyPair, pairAgainProof } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashToken, loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import {
  createPairingCode,
  PAIRING_CODE_TTL_MS,
  type PairDeviceRequest,
  pairDevice,
  registerServerDevice,
  removeDevice,
  serverDeviceIdOf,
} from './device-keys';

const SETUP_SECRET = 'made-up-setup-secret-long-enough-for-32';
const PC = '0192a000-0000-7000-8000-0000000000a1';
const PHONE = '0192a000-0000-7000-8000-0000000000b1';
const SECOND_PHONE = '0192a000-0000-7000-8000-0000000000b2';
const NOW = '2026-12-01T10:00:00.000Z';

let database: ServerDatabase;
let identity: ServerIdentity;
let wallMs: number;
const hub = newKeyPair();
let clock: Clock;

beforeEach(async () => {
  database = await openTestDatabase();
  wallMs = Date.parse(NOW);
  clock = createMonotonicClock({ source: () => wallMs });
  await database.migrate(() => clock.now());
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
});

afterEach(() => database.close());

const deps = (overrides: { maxDevices?: number } = {}) => ({
  db: database.db,
  clock,
  serverId: identity.serverId,
  hubSecretKey: hub.secretKey,
  setupSecretHash: identity.tokenHash,
  ...overrides,
});

function request(
  deviceId: string,
  credential: PairDeviceRequest['credential'],
  overrides: Partial<PairDeviceRequest> = {},
): PairDeviceRequest {
  return {
    credential,
    deviceId,
    publicKey: encodeKey(newKeyPair().publicKey),
    name: 'Made-up device',
    platform: deviceId === PC ? 'windows' : 'android',
    extractionMode: 'self',
    ...overrides,
  };
}

/** A request made with a known key pair, and the proof that key gives when pairing again. */
function keyed(
  deviceId: string,
  credential: PairDeviceRequest['credential'],
  keyPair: KeyPair,
  previous?: KeyPair,
): PairDeviceRequest {
  const ids = { serverId: identity.serverId, deviceId };
  const proof =
    previous && pairAgainProof(previous.secretKey, hub.publicKey, ids, keyPair.publicKey);
  return {
    ...request(deviceId, credential, { publicKey: encodeKey(keyPair.publicKey) }),
    ...(proof ? { previousKeyProof: proof } : {}),
  };
}

const pairPc = () =>
  pairDevice(deps(), request(PC, { kind: 'setup_secret', secret: SETUP_SECRET }));

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  throw new Error('expected a refusal');
}

const storedKey = async (deviceId: string) =>
  (await database.db.select().from(devices).where(eq(devices.id, deviceId)))[0]?.publicKey;

describe('the setup secret', () => {
  it('pairs a PC and keeps its public key', async () => {
    const pc = request(PC, { kind: 'setup_secret', secret: SETUP_SECRET });

    await pairDevice(deps(), pc);

    expect(await storedKey(PC)).toBe(pc.publicKey);
  });

  it('is refused when it does not match', async () => {
    const pc = request(PC, { kind: 'setup_secret', secret: 'x'.repeat(40) });

    expect(await refusal(pairDevice(deps(), pc))).toBe('setup_secret_refused');
    expect(await storedKey(PC)).toBeUndefined();
  });

  it('never pairs a phone, so a secret seen on a phone cannot add one', async () => {
    const phone = request(PHONE, { kind: 'setup_secret', secret: SETUP_SECRET });

    expect(await refusal(pairDevice(deps(), phone))).toBe('setup_secret_refused');
  });
});

describe('pairing codes', () => {
  it('are made by a paired PC, stored only as a hash, and expire in 10 minutes', async () => {
    await pairPc();

    const { code, expiresAt } = await createPairingCode(deps(), PC);

    const rows = await database.db.select().from(pairingCodes);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.codeHash).toBe(hashToken(code));
    expect(JSON.stringify(rows)).not.toContain(code);
    expect(Date.parse(expiresAt) - wallMs).toBeGreaterThanOrEqual(PAIRING_CODE_TTL_MS);
    expect(Date.parse(expiresAt) - wallMs).toBeLessThan(PAIRING_CODE_TTL_MS + 1000);
  });

  it('pair a phone once', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);
    const phone = request(PHONE, { kind: 'code', code });

    await pairDevice(deps(), phone);

    expect(await storedKey(PHONE)).toBe(phone.publicKey);
    const second = request(SECOND_PHONE, { kind: 'code', code });
    expect(await refusal(pairDevice(deps(), second))).toBe('pairing_code_refused');
    expect(await storedKey(SECOND_PHONE)).toBeUndefined();
  });

  it('only one of two devices racing with one code pairs', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);

    const results = await Promise.allSettled([
      pairDevice(deps(), request(PHONE, { kind: 'code', code })),
      pairDevice(deps(), request(SECOND_PHONE, { kind: 'code', code })),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('stop working after 10 minutes', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);

    wallMs += PAIRING_CODE_TTL_MS + 60_000;

    const phone = request(PHONE, { kind: 'code', code });
    expect(await refusal(pairDevice(deps(), phone))).toBe('pairing_code_refused');
  });

  it('refuse a code the hub never made', async () => {
    const phone = request(PHONE, { kind: 'code', code: 'a-code-nobody-made' });

    expect(await refusal(pairDevice(deps(), phone))).toBe('pairing_code_refused');
  });

  it('cannot be made by a phone, even a paired one', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);
    await pairDevice(deps(), request(PHONE, { kind: 'code', code }));

    expect(await refusal(createPairingCode(deps(), PHONE))).toBe('pairing_code_not_allowed');
  });

  it('cannot be made by a PC that registered with protocol 1 and has no key', async () => {
    await database.db
      .insert(devices)
      .values({ id: PC, name: 'Old PC', platform: 'windows', extractionMode: 'self' });

    expect(await refusal(createPairingCode(deps(), PC))).toBe('pairing_code_not_allowed');
  });

  it('that can no longer be used are cleared when the next one is made', async () => {
    await pairPc();
    const used = await createPairingCode(deps(), PC);
    await pairDevice(deps(), request(PHONE, { kind: 'code', code: used.code }));
    await createPairingCode(deps(), PC);
    wallMs += PAIRING_CODE_TTL_MS + 60_000;

    const latest = await createPairingCode(deps(), PC);

    const rows = await database.db.select().from(pairingCodes);
    expect(rows.map((row) => row.codeHash)).toEqual([hashToken(latest.code)]);
  });
});

describe('pairing', () => {
  it('again replaces the key a device had', async () => {
    await pairPc();
    const replaced = request(PC, { kind: 'setup_secret', secret: SETUP_SECRET });

    await pairDevice(deps(), replaced);

    expect(await storedKey(PC)).toBe(replaced.publicKey);
  });

  it('again keeps the platform a device first paired with, so a phone can’t become a PC', async () => {
    await pairPc();
    const first = await createPairingCode(deps(), PC);
    const firstKey = newKeyPair();
    await pairDevice(deps(), keyed(PHONE, { kind: 'code', code: first.code }, firstKey));
    const second = await createPairingCode(deps(), PC);

    await pairDevice(deps(), {
      ...keyed(PHONE, { kind: 'code', code: second.code }, newKeyPair(), firstKey),
      platform: 'windows',
    });

    const [row] = await database.db.select().from(devices).where(eq(devices.id, PHONE));
    expect(row?.platform).toBe('android');
    expect(await refusal(createPairingCode(deps(), PHONE))).toBe('pairing_code_not_allowed');
  });

  it('gives a v0.5 device its key and keeps its brief settings', async () => {
    await database.db.insert(devices).values({
      id: PHONE,
      name: 'Old phone',
      platform: 'android',
      extractionMode: 'self',
      timeZone: 'Asia/Kolkata',
      briefTime: '07:30',
    });
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);
    const phone = request(PHONE, { kind: 'code', code });

    await pairDevice(deps(), phone);

    const [row] = await database.db.select().from(devices).where(eq(devices.id, PHONE));
    expect(row).toMatchObject({ publicKey: phone.publicKey, timeZone: 'Asia/Kolkata' });
    expect(row?.briefTime).toBe('07:30');
  });

  it('refuses a key that is not 32 bytes or is a low-order point', async () => {
    const short = request(PC, { kind: 'setup_secret', secret: SETUP_SECRET }, { publicKey: 'abc' });
    const zero = request(
      PC,
      { kind: 'setup_secret', secret: SETUP_SECRET },
      { publicKey: encodeKey(new Uint8Array(32)) },
    );

    expect(await refusal(pairDevice(deps(), short))).toBe('device_key_invalid');
    expect(await refusal(pairDevice(deps(), zero))).toBe('device_key_invalid');
  });

  it('a new device is refused when the hub is full, and the code stays unused', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);

    const full = pairDevice(deps({ maxDevices: 1 }), request(PHONE, { kind: 'code', code }));

    expect(await refusal(full)).toBe('device_limit');
    const [row] = await database.db.select().from(pairingCodes);
    expect(row?.usedAt).toBeNull();
  });
});

describe('removing a device', () => {
  const removedAt = async (deviceId: string) =>
    (await database.db.select().from(devices).where(eq(devices.id, deviceId)))[0]?.removedAt;

  async function pairPhone(id = PHONE) {
    const { code } = await createPairingCode(deps(), PC);
    const phone = request(id, { kind: 'code', code });
    await pairDevice(deps(), phone);
    return phone;
  }

  it('marks it removed and keeps its key, so the hub can still tell it', async () => {
    await pairPc();
    const phone = await pairPhone();

    await removeDevice(deps(), PC, PHONE);

    expect(await removedAt(PHONE)).not.toBeNull();
    expect(await storedKey(PHONE)).toBe(phone.publicKey);
    expect(await removedAt(PC)).toBeNull();
  });

  it('is undone by pairing again, with the new key', async () => {
    await pairPc();
    await pairPhone();
    await removeDevice(deps(), PC, PHONE);

    const again = await pairPhone();

    expect(await removedAt(PHONE)).toBeNull();
    expect(await storedKey(PHONE)).toBe(again.publicKey);
  });

  it('makes room on a full hub', async () => {
    await pairPc();
    await pairPhone();
    const { code } = await createPairingCode(deps(), PC);
    const full = request(SECOND_PHONE, { kind: 'code', code });
    expect(await refusal(pairDevice(deps({ maxDevices: 2 }), full))).toBe('device_limit');

    await removeDevice(deps(), PC, PHONE);
    await pairDevice(deps({ maxDevices: 2 }), full);

    expect(await storedKey(SECOND_PHONE)).toBe(full.publicKey);
  });

  it('is only for a PC with a key, and never the PC itself, the server or a device the hub never saw', async () => {
    await pairPc();
    await pairPhone();
    const serverDevice = serverDeviceIdOf(identity.serverId);
    await registerServerDevice(deps(), {
      deviceId: serverDevice,
      publicKey: newKeyPair().publicKey,
    });

    expect(await refusal(removeDevice(deps(), PHONE, PC))).toBe('device_remove_not_allowed');
    expect(await refusal(removeDevice(deps(), PC, PC))).toBe('device_not_removable');
    expect(await refusal(removeDevice(deps(), PC, serverDevice))).toBe('device_not_removable');
    expect(await refusal(removeDevice(deps(), PC, SECOND_PHONE))).toBe('device_not_removable');
    expect(await removedAt(PC)).toBeNull();
    expect(await removedAt(PHONE)).toBeNull();
  });

  it('twice changes nothing the second time', async () => {
    await pairPc();
    await pairPhone();
    await removeDevice(deps(), PC, PHONE);
    const first = await removedAt(PHONE);
    wallMs += 60_000;

    await removeDevice(deps(), PC, PHONE);

    expect(await removedAt(PHONE)).toBe(first);
  });
});

describe('pairing again with a code (Day 16 security review)', () => {
  async function pairedPhone() {
    await pairPc();
    const keyPair = newKeyPair();
    const { code } = await createPairingCode(deps(), PC);
    await pairDevice(deps(), keyed(PHONE, { kind: 'code', code }, keyPair));
    return keyPair;
  }

  it('works for a device that proves the key it replaces', async () => {
    const old = await pairedPhone();
    const { code } = await createPairingCode(deps(), PC);
    const next = keyed(PHONE, { kind: 'code', code }, newKeyPair(), old);

    await pairDevice(deps(), next);

    expect(await storedKey(PHONE)).toBe(next.publicKey);
  });

  it('is refused without that proof, so a code can’t take over a paired device', async () => {
    const old = await pairedPhone();
    const { code } = await createPairingCode(deps(), PC);

    const stolen = keyed(PHONE, { kind: 'code', code }, newKeyPair());
    expect(await refusal(pairDevice(deps(), stolen))).toBe('device_already_paired');
    // A proof made with some other key, or for another new key, is refused too.
    const forged = keyed(PHONE, { kind: 'code', code }, newKeyPair(), newKeyPair());
    expect(await refusal(pairDevice(deps(), forged))).toBe('device_already_paired');
    const replayed = {
      ...keyed(PHONE, { kind: 'code', code }, newKeyPair(), old),
      publicKey: encodeKey(newKeyPair().publicKey),
    };
    expect(await refusal(pairDevice(deps(), replayed))).toBe('device_already_paired');

    expect(await storedKey(PHONE)).toBe(encodeKey(old.publicKey));
    // The refusal rolled back: the code still pairs a new device.
    await pairDevice(deps(), request(SECOND_PHONE, { kind: 'code', code }));
  });

  it('needs no proof once the device was removed', async () => {
    await pairedPhone();
    await removeDevice(deps(), PC, PHONE);
    const { code } = await createPairingCode(deps(), PC);
    const fresh = request(PHONE, { kind: 'code', code });

    await pairDevice(deps(), fresh);

    expect(await storedKey(PHONE)).toBe(fresh.publicKey);
  });

  it('never takes the server’s own device', async () => {
    await pairPc();
    const { code } = await createPairingCode(deps(), PC);
    const asServer = request(serverDeviceIdOf(identity.serverId), { kind: 'code', code });

    expect(await refusal(pairDevice(deps(), asServer))).toBe('device_already_paired');
  });
});
