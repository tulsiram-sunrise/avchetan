import { pairingCodes, serverMeta } from '@avchetan/db/pg';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock, type HttpFetch } from '@avchetan/shared';
import { newRecoveryKey, recoveryRecipientOf } from '@avchetan/sync';
import {
  encodeKey,
  HEADERS,
  hubKeyProofMatches,
  MAX_PUSH_BYTES,
  newHealthChallenge,
  newKeyPair,
  newTransferKey,
  PROTOCOL_VERSION,
  type PullResponse,
  type PushResponse,
  pairingCodeResponseSchema,
  pairResponseSchema,
  SEALED_CONTENT_TYPE,
  sealRecoveryKey,
  statusResponseSchema,
} from '@avchetan/sync/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDeps, createApp } from './app';
import { loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import { countLongWaiting } from './fallback/left-waiting';
import { toInstant } from './sync/read-pull';
import { RawDevice, type RawOptions, SETUP_SECRET } from './test-devices';

const DEVICE = '0192a000-0000-7000-8000-000000000001';
const OTHER = '0192a000-0000-7000-8000-000000000002';
const NOW = '2026-10-26T10:00:00.000Z';
const hubKey = newKeyPair();

let database: ServerDatabase;
let identity: ServerIdentity;
let app: ReturnType<typeof createApp>;
let wallMs: number;
let now: () => string;
let device: RawDevice;

const fetchFrom =
  (target: ReturnType<typeof createApp>): HttpFetch =>
  (input, init) =>
    Promise.resolve(target.fetch(new Request(input, init)));

/** The hub under test, with `extra` deps; devices paired with it work with every such app. */
const appWith = (extra: Partial<AppDeps> = {}) =>
  createApp({
    db: database.db,
    identity,
    hubKey,
    clock: createMonotonicClock({ source: () => wallMs }),
    version: 'test',
    profile: 'hub',
    nowMs: () => wallMs,
    ...extra,
  });

const hub = () => ({ db: database.db, serverId: identity.serverId, hubKey });

beforeEach(async () => {
  database = await openTestDatabase();
  wallMs = Date.parse(NOW);
  const clock = createMonotonicClock({ source: () => wallMs });
  now = () => clock.now();
  await database.migrate(now);
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
  app = appWith();
});

afterEach(() => database.close());

/** A device paired with the hub (its key in the hub's `devices`), as `/v2/pair` leaves it. */
const pairDevice = (id = DEVICE, platform: 'windows' | 'android' = 'windows') =>
  RawDevice.paired(hub(), fetchFrom(app), { id, platform, now });

async function register() {
  device = await pairDevice();
}

const send = (route: string, body: unknown, options?: RawOptions, from = device) =>
  from.post(route, body, options);

async function push(changes: unknown[], from = device): Promise<PushResponse> {
  const reply = await send('/sync/push', { batchId: crypto.randomUUID(), changes }, {}, from);
  expect(reply.status).toBe(200);
  return reply.body as PushResponse;
}

async function pull(cursor = 0, limit = 500, from = device): Promise<PullResponse> {
  const reply = await send('/sync/pull', { cursor, limit }, {}, from);
  expect(reply.status).toBe(200);
  return reply.body as PullResponse;
}

/** An entry as DEVICE wrote it. */
async function clientRow(content = 'an entry') {
  const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
  const row = await store.write((tx) =>
    store.repos.rawLogs.capture(tx, { content, source: 'desktop_text', capturedTz: 'UTC' }),
  );
  return { ...row, updatedByDevice: DEVICE, originDeviceId: DEVICE };
}

/** What every refusal before a session says, whatever the reason (ADR-0035). */
const REFUSED = { error: { code: 'unauthorized', message: expect.any(String) } };

describe('health', () => {
  it('answers without signing in, and proves it holds the hub key', async () => {
    const challenge = newHealthChallenge();
    const response = await app.request(`/v2/health?challenge=${challenge.challenge}`);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      protocol: PROTOCOL_VERSION,
      serverId: identity.serverId,
      hubPublicKey: encodeKey(hubKey.publicKey),
    });
    expect(hubKeyProofMatches(challenge, hubKey.publicKey, identity.serverId, body.proof)).toBe(
      true,
    );
    expect(response.headers.get(HEADERS.requestId)).toBeTruthy();
  });

  it('answers an app from before v0.6.0 with a proof it can never match, so it sends nothing', async () => {
    const challenge = 'ab'.repeat(16);
    const first = await (await app.request(`/v1/health?challenge=${challenge}`)).json();
    const second = await (await app.request(`/v1/health?challenge=${challenge}`)).json();

    expect(first).toMatchObject({ status: 'ok', serverId: identity.serverId, protocol: 2 });
    expect(first.proof).toMatch(/^[0-9a-f]{64}$/);
    expect(second.proof).not.toBe(first.proof);
  });
});

describe('protocol 1', () => {
  it('answers every other /v1 route with 426, the token or not', async () => {
    for (const path of ['/v1/sync/push', '/v1/sync/pull', '/v1/devices/register', '/v1/status']) {
      const response = await app.request(path, {
        method: 'POST',
        headers: { Authorization: `Bearer ${SETUP_SECRET}`, [HEADERS.protocol]: '1' },
      });
      expect(response.status).toBe(426);
      expect(await response.json()).toMatchObject({
        error: { code: 'protocol_unsupported', details: { supported: 2 } },
      });
    }
  });
});

describe('signing in (ADR-0035)', () => {
  beforeEach(register);

  it('seals the answer, so the reply on the wire shows nothing of the rows', async () => {
    const row = await clientRow('a private entry');
    await push([{ table: 'raw_logs', row }]);

    const { response } = await send('/sync/pull', { cursor: 0 });

    expect(response.headers.get('Content-Type')).toBe(SEALED_CONTENT_TYPE);
    const wire = new TextDecoder().decode(await response.arrayBuffer());
    expect(wire).not.toContain('private');
  });

  it('refuses a device the hub has no key for', async () => {
    const stranger = new RawDevice(fetchFrom(app), OTHER, newKeyPair(), hub(), now);

    const reply = await send('/sync/pull', { cursor: 0 }, {}, stranger);

    expect(reply.status).toBe(401);
    expect(reply.body).toMatchObject(REFUSED);
  });

  it('refuses a paired device’s ID with another key', async () => {
    const impostor = new RawDevice(fetchFrom(app), DEVICE, newKeyPair(), hub(), now);

    expect((await send('/sync/pull', { cursor: 0 }, {}, impostor)).status).toBe(401);
  });

  it('refuses a changed byte, a changed header and a replay, all alike', async () => {
    const flip = (sealed: Uint8Array) => {
      const changed = sealed.slice();
      changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
      return changed;
    };
    const requestId = crypto.randomUUID();
    expect((await send('/status', {}, { requestId })).status).toBe(200);

    const refused = [
      await send('/status', {}, { tamper: flip }),
      await send('/status', {}, { headers: { [HEADERS.sentAt]: '2026-10-26T10:00:01.000Z' } }),
      await send('/status', {}, { requestId }),
    ];

    for (const reply of refused) {
      expect(reply.status).toBe(401);
      expect(reply.body).toMatchObject(REFUSED);
    }
  });

  it('tells a device its clock is off, sealed, when only the time is wrong', async () => {
    const reply = await send('/status', {}, { sentAt: '2026-10-26T09:54:00.000Z' });

    expect(reply.status).toBe(400);
    expect(reply.response.headers.get('Content-Type')).toBe(SEALED_CONTENT_TYPE);
    expect(reply.body).toMatchObject({
      error: { code: 'clock_skew', details: { serverTime: expect.any(String) } },
    });
  });

  it('refuses a request sealed for another route', async () => {
    const reply = await send('/sync/pull', { cursor: 0 }, { sendTo: '/status' });

    expect(reply.status).toBe(401);
  });

  it('refuses a protocol it does not speak, and a device ID that is not a UUID', async () => {
    expect((await send('/status', {}, { headers: { [HEADERS.protocol]: '3' } })).status).toBe(426);
    expect(
      (await send('/status', {}, { headers: { [HEADERS.device]: 'not-a-uuid' } })).status,
    ).toBe(401);
  });

  it('limits a device to 60 requests a minute, pulls apart', async () => {
    const status = () => send('/status', {});
    for (let i = 0; i < 60; i += 1) expect((await status()).status).toBe(200);

    const reply = await status();
    expect(reply.status).toBe(429);
    expect(reply.response.headers.get('Retry-After')).toBe('60');
    // Pulls have their own budget, so a long first download goes on.
    await pull();
    wallMs += 60_000;
    expect((await status()).status).toBe(200);
  });

  it('lets a first download pull hundreds of pages in a minute, not unlimited', async () => {
    for (let i = 0; i < 600; i += 1) await pull();
    expect((await send('/sync/pull', { cursor: 0 })).status).toBe(429);
    // 600 sealed requests: 8 s on a free machine, 40 s on a busy CI runner.
  }, 120_000);

  it('refuses a body over the limit', async () => {
    const reply = await send('/sync/push', { padding: 'x'.repeat(MAX_PUSH_BYTES + 1) });

    expect(reply.status).toBe(413);
  });
});

describe('push and pull', () => {
  beforeEach(async () => {
    await register();
  });

  it('gives a pushed row back exactly as the client holds it', async () => {
    const row = await clientRow();

    const pushed = await push([{ table: 'raw_logs', row }]);
    const { changes, nextCursor, hasMore } = await pull();

    expect(pushed).toMatchObject({ acked: [{ table: 'raw_logs', id: row.id }], rejected: [] });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.row).toEqual(row);
    expect(nextCursor).toBe(changes[0]?.seq);
    expect(hasMore).toBe(false);
  });

  it('keeps the newer row, and acks the older one', async () => {
    const row = await clientRow();
    const newer = { ...row, status: 'processed', updatedAt: '2026-10-26T10:00:10.000Z' };
    const older = { ...row, status: 'error', updatedAt: '2026-10-26T10:00:05.000Z' };
    await push([{ table: 'raw_logs', row: newer }]);
    const { nextCursor } = await pull();

    const result = await push([{ table: 'raw_logs', row: older }]);

    expect(result.acked).toHaveLength(1);
    expect((await pull(nextCursor)).changes).toEqual([]);
    expect((await pull()).changes[0]?.row).toMatchObject({ status: 'processed' });
  });

  it('has no further effect when a batch is pushed twice', async () => {
    const row = await clientRow();
    await push([{ table: 'raw_logs', row }]);
    const { nextCursor } = await pull();

    await push([{ table: 'raw_logs', row }]);

    expect((await pull(nextCursor)).changes).toEqual([]);
  });

  it('carries a delete as a row', async () => {
    const row = await clientRow();
    await push([{ table: 'raw_logs', row }]);
    const { nextCursor } = await pull();
    const deletedAt = '2026-10-26T10:00:10.000Z';

    await push([{ table: 'raw_logs', row: { ...row, deletedAt, updatedAt: deletedAt } }]);

    expect((await pull(nextCursor)).changes[0]?.row).toMatchObject({ id: row.id, deletedAt });
  });

  it('keeps the stored text of a raw log, whatever arrives', async () => {
    const row = await clientRow('the original');
    await push([{ table: 'raw_logs', row }]);
    const changed = { ...row, content: 'changed', updatedAt: '2026-10-26T10:00:10.000Z' };

    await push([{ table: 'raw_logs', row: changed }]);

    expect((await pull()).changes[0]?.row).toMatchObject({
      content: 'the original',
      updatedAt: changed.updatedAt,
    });
  });

  it('rejects only the row with a problem', async () => {
    const good = await clientRow('good');
    const bad = { ...(await clientRow('bad')), status: 'Not A Status' };

    const result = await push([
      { table: 'raw_logs', row: good },
      { table: 'raw_logs', row: bad },
      { table: 'settings', row: { id: 'x' } },
    ]);

    expect(result.acked).toEqual([{ table: 'raw_logs', id: good.id }]);
    expect(result.rejected).toMatchObject([
      { id: bad.id, code: 'validation' },
      { table: 'settings', id: 'x', code: 'unknown_table' },
    ]);
  });

  it('rejects a row from a clock more than 5 minutes ahead', async () => {
    const row = { ...(await clientRow()), updatedAt: '2026-10-26T10:06:00.000Z' };

    const result = await push([{ table: 'raw_logs', row }]);

    expect(result.rejected).toMatchObject([{ code: 'clock_skew' }]);
    expect((await pull()).changes).toEqual([]);
  });

  it('pages across tables in order, missing nothing', async () => {
    const task = {
      id: crypto.randomUUID(),
      createdAt: NOW,
      updatedAt: NOW,
      updatedByDevice: DEVICE,
      deletedAt: null,
      rawLogId: null,
      projectId: null,
      categoryId: null,
      title: 'A task',
      notes: null,
      dueDate: '2026-11-07',
      completedAt: null,
      origin: 'user',
      isUserEdited: false,
      ordinal: null,
      completionNote: null,
      progressPct: null,
      cancelledAt: null,
      routineId: null,
      routineDate: null,
      remindAt: null,
    };
    await push([
      { table: 'raw_logs', row: await clientRow('1') },
      { table: 'tasks', row: task },
      { table: 'raw_logs', row: await clientRow('2') },
    ]);

    // The hub writes a push table by table (security spec §6), in the order tables first came.
    const first = await pull(0, 2);
    const second = await pull(first.nextCursor, 2);

    expect(first.hasMore).toBe(true);
    expect(first.remaining).toBe(1);
    expect(first.changes.map((c) => c.row.content)).toEqual(['1', '2']);
    expect(second.hasMore).toBe(false);
    expect(second.remaining).toBe(0);
    expect(second.changes.map((c) => c.table)).toEqual(['tasks']);
    expect(second.changes[0]?.row).toEqual(task);
  });

  it('round-trips a routine with its repeat rule and a day of it', async () => {
    const routine = {
      id: crypto.randomUUID(),
      createdAt: NOW,
      updatedAt: NOW,
      updatedByDevice: DEVICE,
      deletedAt: null,
      title: 'Water plants',
      kind: 'confirm',
      repeatRule: {
        freq: 'monthly',
        start: '2026-11-01',
        byNthWeekday: { nth: -1, weekday: 'friday' },
      },
      windowStart: null,
      windowEnd: null,
      categoryId: null,
      tagId: null,
      pausedAt: null,
      holdsTasks: true,
    };
    const day = {
      id: crypto.randomUUID(),
      createdAt: '2026-10-25T00:00:00.000Z',
      updatedAt: '2026-10-25T00:00:00.000Z',
      updatedByDevice: DEVICE,
      deletedAt: null,
      routineId: routine.id,
      scheduledDate: '2026-10-26',
      status: 'open',
      statusAt: null,
      rawLogId: null,
    };

    const result = await push([
      { table: 'routines', row: routine },
      { table: 'routine_days', row: day },
      { table: 'routines', row: { ...routine, id: crypto.randomUUID(), repeatRule: 'FREQ=DAILY' } },
    ]);

    expect(result.acked).toHaveLength(2);
    expect(result.rejected).toMatchObject([{ table: 'routines', code: 'validation' }]);
    expect((await pull()).changes.map((c) => c.row)).toEqual([routine, day]);
  });

  // A newer app's values pass through the hub unchanged (ADR-0032).
  it('stores and passes on an enum value or a repeat-rule field it does not know', async () => {
    const entry = { ...(await clientRow()), source: 'mobile_clipboard' };
    const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
    const routine = await store.write((tx) =>
      store.repos.routines.create(tx, {
        title: 'Water plants',
        kind: 'confirm',
        repeatRule: { freq: 'weekly', start: '2026-10-26', byWeekday: ['monday'] },
      }),
    );
    const newerRule = {
      ...routine,
      updatedByDevice: DEVICE,
      repeatRule: { ...(routine.repeatRule as object), bySetPos: [1] },
    };

    const result = await push([
      { table: 'raw_logs', row: entry },
      { table: 'routines', row: newerRule },
    ]);

    expect(result.rejected).toEqual([]);
    expect(result.acked).toHaveLength(2);
    expect((await pull()).changes.map((c) => c.row)).toEqual([entry, newerRule]);
  });
});

describe('who a request and a row come from (R28)', () => {
  let other: RawDevice;

  beforeEach(async () => {
    await register();
    other = await pairDevice(OTHER, 'android');
  });

  it('stamps every pushed row with the device that signed the push', async () => {
    const row = await clientRow();

    await push([{ table: 'raw_logs', row: { ...row, updatedByDevice: OTHER } }]);

    expect((await pull()).changes[0]?.row).toMatchObject({ updatedByDevice: DEVICE });
  });

  it('keeps who first wrote a row, whatever a later push says', async () => {
    const row = await clientRow();
    await push([{ table: 'raw_logs', row }]);

    const moved = { ...row, originDeviceId: OTHER, updatedAt: '2026-10-26T10:00:10.000Z' };
    await push([{ table: 'raw_logs', row: moved }], other);

    expect((await pull()).changes[0]?.row).toMatchObject({
      originDeviceId: row.originDeviceId,
      updatedByDevice: OTHER,
      updatedAt: moved.updatedAt,
    });
  });

  it('keeps the platform a device paired with, so a phone can’t make itself a PC', async () => {
    await send('/devices/register', { name: 'Phone', platform: 'windows' }, {}, other);

    const reply = await send('/pairing-codes', {}, {}, other);
    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ error: { code: 'pairing_code_not_allowed' } });
  });

  it('updates only the signed-in device when it registers', async () => {
    await send('/devices/register', { name: 'Renamed', platform: 'windows' });

    const reply = await send('/status', {}, {}, other);
    const { devices } = statusResponseSchema.parse(reply.body);
    expect(devices.map((d) => [d.id, d.name]).sort()).toEqual([
      [DEVICE, 'Renamed'],
      [OTHER, 'Test'],
    ]);
  });
});

describe('status', () => {
  const status = (target = device) => target.post('/status', {});

  it('describes the server, its devices and the entries that need attention', async () => {
    await register();
    const waiting = await clientRow('waiting');
    const failed = { ...(await clientRow('failed')), status: 'error' };
    const deleted = { ...(await clientRow('deleted')), deletedAt: NOW };
    await push([waiting, failed, deleted].map((row) => ({ table: 'raw_logs', row })));

    const reply = await status();

    expect(reply.status).toBe(200);
    const body = statusResponseSchema.parse(reply.body);
    expect(body).toMatchObject({
      version: 'test',
      profile: 'hub',
      logs: { waiting: 1, failed: 1 },
    });
    expect(body.devices).toEqual([
      {
        id: DEVICE,
        name: 'Test',
        platform: 'windows',
        extractionMode: 'self',
        lastSeenAt: expect.stringMatching(/^2026-10-26T10:00:00\.\d{3}Z$/),
        createdAt: expect.stringMatching(/^2026-10-26T10:00:00\.\d{3}Z$/),
        paired: true,
      },
    ]);
    // This server has no models of its own.
    expect(body.ai).toBeUndefined();
  });

  it("reports whether the server's own models can be used", async () => {
    const ai = [
      { job: 'organizing', provider: 'ollama', model: 'm', readiness: 'ollama_not_running' },
    ] as const;
    await register();
    const withAi = new RawDevice(
      fetchFrom(appWith({ checkAi: async () => [...ai] })),
      DEVICE,
      device.keyPair,
      hub(),
      now,
    );

    expect(statusResponseSchema.parse((await status(withAi)).body).ai).toEqual(ai);
  });

  it('says whether the server keeps up with organizing, when it organizes', async () => {
    await register();
    const ordinary = await clientRow('waiting');
    const secret = { ...(await clientRow('private')), privacy: 'local_only' };
    await push([ordinary, secret].map((row) => ({ table: 'raw_logs', row })));

    const read = async (minutes: number) => {
      const organizing = appWith({
        organizing: async () => ({
          waitingLong: await countLongWaiting(database.db, minutes),
          serverDevice: { errorCode: 'internal', okAt: NOW },
        }),
      });
      const asked = new RawDevice(fetchFrom(organizing), DEVICE, device.keyPair, hub(), now);
      return statusResponseSchema.parse((await status(asked)).body);
    };

    // Just pushed: waiting no time at all, but not an hour. The private one never counts.
    expect((await read(0)).logs).toEqual({ waiting: 2, failed: 0, waitingLong: 1 });
    expect((await read(60)).logs.waitingLong).toBe(0);
    expect((await read(60)).serverDevice).toEqual({ errorCode: 'internal', okAt: NOW });
  });
});

describe('pairing (security spec §2)', () => {
  const sleeps: number[] = [];

  beforeEach(async () => {
    sleeps.length = 0;
    app = appWith({
      pairing: { urls: () => ['http://192.168.1.5:8787'] },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await register();
  });

  /** A new device asking to pair: sealed with its new key, which travels in a header. */
  const newcomer = (platform: 'android' | 'windows', id = crypto.randomUUID()) => {
    const keyPair = newKeyPair();
    const newDevice = new RawDevice(fetchFrom(app), id, keyPair, hub(), now);
    const pair = (credential: unknown, key = keyPair.publicKey) =>
      newDevice.post(
        '/pair',
        { name: 'New', platform, credential },
        { headers: { [HEADERS.deviceKey]: encodeKey(key) } },
      );
    return { newDevice, pair };
  };

  it('tells a device where the hub is, for the pairing code', async () => {
    const reply = await send('/pairing', {});

    expect(reply.body).toEqual({
      serverId: identity.serverId,
      urls: ['http://192.168.1.5:8787'],
      recoveryRecipient: null,
      dataEpoch: identity.dataEpoch,
    });
  });

  it('pairs a phone with a PC’s code once, and the phone then syncs as itself', async () => {
    const { code } = pairingCodeResponseSchema.parse((await send('/pairing-codes', {})).body);
    const phone = newcomer('android');

    expect((await phone.pair({ kind: 'code', code })).status).toBe(200);
    expect((await phone.newDevice.post('/sync/pull', { cursor: 0 })).status).toBe(200);

    const reused = await newcomer('android').pair({ kind: 'code', code });
    expect(reused.status).toBe(401);
    expect(reused.body).toMatchObject({ error: { code: 'pairing_code_refused' } });
  });

  it('gives no code to a phone', async () => {
    const phone = await pairDevice(OTHER, 'android');

    const reply = await send('/pairing-codes', {}, {}, phone);

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ error: { code: 'pairing_code_not_allowed' } });
  });

  it('pairs a PC with the setup secret, never a phone', async () => {
    const pc = await newcomer('windows').pair({ kind: 'setup_secret', secret: SETUP_SECRET });
    expect(pc.status).toBe(200);

    const phone = await newcomer('android').pair({ kind: 'setup_secret', secret: SETUP_SECRET });
    expect(phone.status).toBe(401);
    expect(phone.body).toMatchObject({ error: { code: 'setup_secret_refused' } });
  });

  it('refuses a pairing sealed with another key than the one it asks the hub to keep', async () => {
    const pc = newcomer('windows');

    const reply = await pc.pair(
      { kind: 'setup_secret', secret: SETUP_SECRET },
      newKeyPair().publicKey,
    );

    expect(reply.status).toBe(401);
    expect(reply.body).toMatchObject(REFUSED);
  });

  it('hands the sealed recovery key to the device that uses the code, once (ADR-0036)', async () => {
    const sealedRecoveryKey = sealRecoveryKey(new Uint8Array(32).fill(7), newTransferKey(), 'x');
    const { code } = pairingCodeResponseSchema.parse(
      (await send('/pairing-codes', { sealedRecoveryKey })).body,
    );
    const phone = newcomer('android');

    const paired = pairResponseSchema.parse((await phone.pair({ kind: 'code', code })).body);

    expect(paired.sealedRecoveryKey).toBe(sealedRecoveryKey);
    const [left] = await database.db.select().from(pairingCodes);
    expect(left?.sealedRecoveryKey).toBeNull();
  });

  it('keeps the first recovery key’s public half; later devices learn it', async () => {
    const first = recoveryRecipientOf(newRecoveryKey());
    const second = recoveryRecipientOf(newRecoveryKey());

    expect((await send('/recovery-recipient', { recipient: first })).body).toEqual({
      recipient: first,
    });
    expect((await send('/recovery-recipient', { recipient: second })).body).toEqual({
      recipient: first,
    });
    expect((await send('/pairing', {})).body).toMatchObject({ recoveryRecipient: first });

    const { code } = pairingCodeResponseSchema.parse((await send('/pairing-codes', {})).body);
    const paired = pairResponseSchema.parse(
      (await newcomer('android').pair({ kind: 'code', code })).body,
    );
    expect(paired).toMatchObject({ recoveryRecipient: first, sealedRecoveryKey: null });
  });

  it('refuses something that isn’t a recovery key’s public half', async () => {
    const preQuantum = 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj';
    for (const recipient of ['AGE-SECRET-KEY-PQ-1', preQuantum]) {
      expect((await send('/recovery-recipient', { recipient })).status).toBe(400);
    }
  });

  it('makes each wrong code or secret wait longer, so guessing is slow', async () => {
    const guesser = newcomer('windows');
    for (let i = 0; i < 3; i += 1) {
      await guesser.pair({ kind: 'setup_secret', secret: `wrong-${i}` });
    }

    expect(sleeps).toEqual([100, 200]);
  });
});

describe('removing a device (security spec §5)', () => {
  let phone: RawDevice;

  beforeEach(async () => {
    await register();
    phone = await pairDevice(OTHER, 'android');
  });

  const remove = (deviceId: string, by = device) => send('/devices/remove', { deviceId }, {}, by);

  it('stops the device at once, tells only it why, and the others keep working', async () => {
    const removed = await remove(OTHER);
    expect(removed).toMatchObject({ status: 200, body: { deviceId: OTHER } });

    const refused = await send('/sync/pull', { cursor: 0 }, {}, phone);
    // Sealed with the removed device's own key: nobody else learns the device was removed.
    expect(refused.response.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(refused).toMatchObject({ status: 401, body: { error: { code: 'device_removed' } } });

    expect((await send('/sync/pull', { cursor: 0 })).status).toBe(200);
    const { devices } = statusResponseSchema.parse((await send('/status', {})).body);
    expect(devices.map((d) => d.id)).toEqual([DEVICE]);
  });

  it('is refused from a phone', async () => {
    const reply = await remove(DEVICE, phone);

    expect(reply).toMatchObject({
      status: 403,
      body: { error: { code: 'device_remove_not_allowed' } },
    });
    expect((await send('/sync/pull', { cursor: 0 })).status).toBe(200);
  });

  it("can't remove the PC asking, so it doesn't lock itself out", async () => {
    const reply = await remove(DEVICE);

    expect(reply).toMatchObject({ status: 409, body: { error: { code: 'device_not_removable' } } });
    expect((await send('/sync/pull', { cursor: 0 })).status).toBe(200);
  });

  it('a device someone else removed keeps a stranger from learning it: a forged request gets the plain 401', async () => {
    await remove(OTHER);
    const stranger = new RawDevice(fetchFrom(app), OTHER, newKeyPair(), hub(), now);

    const reply = await stranger.post('/sync/pull', { cursor: 0 });

    expect(reply.response.headers.get('Content-Type')).not.toBe('application/octet-stream');
    expect(reply).toMatchObject({ status: 401, body: REFUSED });
  });
});

describe('toInstant', () => {
  it.each([
    ['2026-10-26 14:03:11.402+00', '2026-10-26T14:03:11.402Z'],
    ['2026-10-26 14:03:11+00', '2026-10-26T14:03:11.000Z'],
    ['2026-10-26 19:33:11.402+05:30', '2026-10-26T14:03:11.402Z'],
  ])('reads %s', (stored, expected) => {
    expect(toInstant(stored)).toBe(expected);
  });
});

describe('server identity', () => {
  it('stays the same across starts, and generates a token only once', async () => {
    const fresh = await openTestDatabase();
    await fresh.migrate(() => NOW);

    const first = await loadServerIdentity(fresh.db, undefined);
    const second = await loadServerIdentity(fresh.db, undefined);

    expect(first.generatedToken).toHaveLength(43);
    expect(second).toEqual({ ...first, generatedToken: null });
    await fresh.close();
  });

  it('keeps its data epoch until asked for a new one, and gives an empty one a value', async () => {
    const fresh = await openTestDatabase();
    await fresh.migrate(() => NOW);
    const first = await loadServerIdentity(fresh.db, undefined);

    const reset = await loadServerIdentity(fresh.db, undefined, { resetDataEpoch: true });
    expect(reset.serverId).toBe(first.serverId);
    expect(reset.dataEpoch).not.toBe(first.dataEpoch);
    expect((await loadServerIdentity(fresh.db, undefined)).dataEpoch).toBe(reset.dataEpoch);

    // What a snapshot restore leaves behind.
    await fresh.db.update(serverMeta).set({ dataEpoch: null });
    const after = await loadServerIdentity(fresh.db, undefined);
    expect(after.dataEpoch).toMatch(/^[0-9a-f-]{36}$/);
    expect(after.dataEpoch).not.toBe(reset.dataEpoch);
    await fresh.close();
  });
});
