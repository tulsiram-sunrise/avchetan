import { openTestStore } from '@avchetan/db/testing';
import {
  configureLogging,
  createMonotonicClock,
  type HttpFetch,
  LlmError,
  type LogRecord,
} from '@avchetan/shared';
import { createMemoryLogSink } from '@avchetan/shared/testing';
import { encodeKey, HEADERS, MAX_PUSH_BYTES, newKeyPair } from '@avchetan/sync/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDeps, createApp, MAX_REQUEST_BYTES } from './app';
import { loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import { createRateLimiter, MAX_FROM_ADDRESS } from './rate-limit';
import { MANY_DELETES } from './routes/sync';
import { RawDevice, SETUP_SECRET } from './test-devices';

/**
 * Limits and checks a stranger on the network, or someone holding a lost device's key, runs into
 * (v0.5.0 Day 8, moved to protocol 2 in v0.6.0 Day 5).
 */

const DEVICE = '0192a000-0000-7000-8000-000000000001';
const NOW = '2026-10-26T10:00:00.000Z';
const hubKey = newKeyPair();

let database: ServerDatabase;
let identity: ServerIdentity;
let wallMs: number;
let records: LogRecord[];
let now: () => string;

beforeEach(async () => {
  database = await openTestDatabase();
  wallMs = Date.parse(NOW);
  const clock = createMonotonicClock({ source: () => wallMs });
  now = () => clock.now();
  await database.migrate(now);
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
  const memory = createMemoryLogSink();
  records = memory.records;
  configureLogging({ sink: memory.sink });
});

afterEach(() => database.close());

const hub = () => ({ db: database.db, serverId: identity.serverId, hubKey });

function app(overrides: Partial<AppDeps> = {}) {
  const server = createApp({
    db: database.db,
    identity,
    hubKey,
    clock: createMonotonicClock({ source: () => wallMs }),
    version: 'test',
    profile: 'hub',
    nowMs: () => wallMs,
    pairing: { urls: () => [] },
    ...overrides,
  });
  const fetch: HttpFetch = (input, init) => Promise.resolve(server.fetch(new Request(input, init)));
  return { server, fetch };
}

/** A device the hub knows. */
const paired = ({ fetch }: { fetch: HttpFetch }, id = DEVICE) =>
  RawDevice.paired(hub(), fetch, { id, now });

/** A device the hub has never seen, or someone guessing. */
const stranger = ({ fetch }: { fetch: HttpFetch }) =>
  new RawDevice(fetch, crypto.randomUUID(), newKeyPair(), hub(), now);

const warnings = (message: string) =>
  records.filter((record) => record.level === 'warn' && record.message === message);

describe('protocol 1’s token routes', () => {
  it('are gone: a lost device is removed on its own, not by changing a shared token', async () => {
    const target = app({ clientAddress: () => '::1' });
    const device = await paired(target);

    expect((await device.post('/token/rotate', {})).status).toBe(404);
  });
});

describe('request bodies', () => {
  it('are limited on every route, and a push may be larger', async () => {
    const device = await paired(app());

    const search = await device.post('/search', { text: 'x'.repeat(MAX_REQUEST_BYTES) });
    expect(search.status).toBe(413);
    expect(search.body).toMatchObject({ error: { code: 'payload_too_large' } });

    const push = await device.post('/sync/push', {
      batchId: DEVICE,
      changes: [{ table: 'none', row: { id: 'x', padding: 'x'.repeat(MAX_REQUEST_BYTES) } }],
    });
    expect(push.status).toBe(200);
    const tooBig = await device.post('/sync/push', {
      batchId: DEVICE,
      changes: [{ table: 'none', row: { id: 'x', padding: 'x'.repeat(MAX_PUSH_BYTES) } }],
    });
    expect(tooBig.status).toBe(413);
  });
});

describe('refused requests', () => {
  it('wait longer each time from one address, and are logged as a reason, nothing more', async () => {
    const waits: number[] = [];
    const target = app({
      clientAddress: () => '203.0.113.9',
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    const guesser = stranger(target);

    for (let n = 0; n < 5; n += 1) {
      expect((await guesser.post('/status', { secret: 'a guessed thing' })).status).toBe(401);
    }

    expect(waits).toEqual([100, 200, 400, 800]);
    expect(warnings('sign-in failed')).toHaveLength(1);
    expect(warnings('request refused')[0]?.fields).toEqual({
      reason: 'unknown_device',
      deviceId: guesser.id,
    });
    expect(JSON.stringify(records)).not.toContain('a guessed thing');
    expect(JSON.stringify(records)).not.toContain('203.0.113.9');
  });

  it('start again from no wait after a request opens', async () => {
    const waits: number[] = [];
    const target = app({
      clientAddress: () => '203.0.113.9',
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    const device = await paired(target);
    const guesser = stranger(target);
    await guesser.post('/status', {});
    await guesser.post('/status', {});
    await device.post('/status', {});

    await guesser.post('/status', {});

    expect(waits).toEqual([100]);
  });

  it('can’t be reset by a pairing request, which any key can seal', async () => {
    const waits: number[] = [];
    const target = app({
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    const keyPair = newKeyPair();
    const pc = new RawDevice(target.fetch, crypto.randomUUID(), keyPair, hub(), now);
    const pair = (secret: string) =>
      pc.post(
        '/pair',
        { name: 'PC', platform: 'windows', credential: { kind: 'setup_secret', secret } },
        { headers: { [HEADERS.deviceKey]: encodeKey(keyPair.publicKey) } },
      );

    await pair('wrong-1');
    await pair('wrong-2');
    await pair('wrong-3');

    expect(waits).toEqual([100, 200]);
  });
});

describe('requests from one address', () => {
  it('are limited whatever device they name, signed in or not', async () => {
    const target = app({ clientAddress: () => '203.0.113.9', sleep: async () => {} });
    const guesser = stranger(target);
    let last = 0;
    for (let n = 0; n <= MAX_FROM_ADDRESS; n += 1) {
      last = (await guesser.post('/status', {})).status;
    }

    expect(last).toBe(429);
  });

  it('forget windows that ended, so made-up keys don’t pile up', () => {
    let nowMs = 0;
    const limit = createRateLimiter(() => nowMs);
    for (let n = 0; n < 100; n += 1) limit(`made-up-${n}`);
    expect(limit.size).toBe(100);

    nowMs = 61_000;
    limit('one-more');

    expect(limit.size).toBe(1);
  });
});

describe('pairing devices', () => {
  it('stops at the most devices a server takes, and still lets a known one pair again', async () => {
    const target = app({ maxDevices: 2 });
    const pcs = [newKeyPair(), newKeyPair(), newKeyPair()].map((keyPair) => ({
      keyPair,
      device: new RawDevice(target.fetch, crypto.randomUUID(), keyPair, hub(), now),
    }));
    const pair = ({ keyPair, device }: (typeof pcs)[number]) =>
      device.post(
        '/pair',
        {
          name: 'PC',
          platform: 'windows',
          credential: { kind: 'setup_secret', secret: SETUP_SECRET },
        },
        { headers: { [HEADERS.deviceKey]: encodeKey(keyPair.publicKey) } },
      );
    const [first, second, third] = pcs as [(typeof pcs)[0], (typeof pcs)[0], (typeof pcs)[0]];

    expect((await pair(first)).status).toBe(200);
    expect((await pair(second)).status).toBe(200);
    const refused = await pair(third);

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { code: 'device_limit' } });
    expect((await pair(first)).status).toBe(200);
  });
});

describe('health', () => {
  it('answers no proof without a challenge, or for one that isn’t a key', async () => {
    const { server } = app();
    for (const query of ['', '?challenge=short', '?challenge=ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ']) {
      const plain = (await (await server.request(`/v2/health${query}`)).json()) as object;
      expect(plain).not.toHaveProperty('proof');
    }
  });

  it('asks the database at most once a second', async () => {
    const { server } = app();
    let queries = 0;
    const execute = database.db.execute.bind(database.db);
    database.db.execute = ((query: Parameters<typeof execute>[0]) => {
      queries += 1;
      return execute(query);
    }) as typeof database.db.execute;

    for (let n = 0; n < 5; n += 1) expect((await server.request('/v2/health')).status).toBe(200);
    expect(queries).toBe(1);
    wallMs += 1_000;
    await server.request('/v2/health');

    expect(queries).toBe(2);
  });
});

describe('a failed answer', () => {
  it('sends the code and a fixed message, never the error’s own text', async () => {
    const device = await paired(
      app({
        ask: async () => {
          throw new LlmError('llm_unavailable', 'Bad request near "met Asha about the loan"');
        },
      }),
    );

    const events = JSON.stringify(
      await device.stream('/ask', { question: 'Who did I meet?', timeZone: 'UTC' }),
    );

    expect(events).toContain('"code":"llm_unavailable"');
    expect(events).not.toContain('Asha');
  });

  it('says only that the hub couldn’t answer, for an error it has no words for', async () => {
    const device = await paired(
      app({
        ask: async () => {
          throw new Error('connect ECONNREFUSED 10.0.0.7:11434 while reading "met Asha"');
        },
      }),
    );

    const events = JSON.stringify(
      await device.stream('/ask', { question: 'Who?', timeZone: 'UTC' }),
    );

    expect(events).not.toContain('Asha');
    expect(events).not.toContain('10.0.0.7');
  });

  it('keeps the model’s code for a brief or command, so the device can show its help', async () => {
    const failing = async () => {
      throw new LlmError('llm_unavailable', 'Timed out reading "met Asha about the loan"');
    };
    const device = await paired(app({ brief: failing, command: failing }));

    const brief = await device.post('/brief', {
      date: '2026-11-24',
      timeZone: 'UTC',
      replace: false,
    });
    const command = await device.post('/command', { input: 'water plants', examples: [] });

    for (const reply of [brief, command]) {
      expect(reply.status).toBe(503);
      expect(reply.body).toMatchObject({ error: { code: 'llm_unavailable' } });
      expect(JSON.stringify(reply.body)).not.toContain('Asha');
    }
  });

  it('logs where an unexpected error was thrown, never its text', async () => {
    const device = await paired(
      app({
        checkAi: async () => {
          throw new TypeError('Cannot read "met Asha about the loan"');
        },
      }),
    );

    const reply = await device.post('/status', {});

    expect(reply.status).toBe(500);
    const failure = records.find((record) => record.message === 'request failed');
    expect(failure?.fields).toMatchObject({
      path: '/v2/status',
      code: 'internal',
      error: 'TypeError',
      at: expect.stringMatching(/apps\/server\/src\/hardening\.test\.ts:\d+:\d+\)$/),
    });
    expect(JSON.stringify(records)).not.toContain('Asha');
  });
});

describe('a push that deletes many rows', () => {
  it('is logged with its count', async () => {
    const device = await paired(app());
    const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
    const rows = [];
    for (let n = 0; n < MANY_DELETES; n += 1) {
      const task = await store.write((tx) => store.repos.tasks.create(tx, { title: `${n}` }));
      rows.push({ table: 'tasks', row: { ...task, deletedAt: NOW } });
    }

    await device.post('/sync/push', { batchId: DEVICE, changes: rows });

    expect(warnings('push deletes many rows')).toEqual([
      expect.objectContaining({ fields: { deviceId: DEVICE, rows: MANY_DELETES } }),
    ]);
  });
});
