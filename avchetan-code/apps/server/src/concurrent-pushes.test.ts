import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock } from '@avchetan/shared';
import { newKeyPair, type PullResponse } from '@avchetan/sync/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { loadServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import { RawDevice, SETUP_SECRET } from './test-devices';

/**
 * Only Postgres runs transactions side by side; PGlite has one connection, so pushes there never
 * overlap. CI sets `TEST_DATABASE_URL` (docs/architecture/sync-protocol.md#pull--post-v2syncpull-with--cursor-n-limit-500-).
 * Comes before v0.6.0's batched upserts, which must keep this true.
 */
const hubKey = newKeyPair();
const onPostgres = Boolean(process.env.TEST_DATABASE_URL);

const NOW = '2026-10-26T10:00:00.000Z';
const DEVICES = 8;
const BATCHES = 10;
const ROWS_PER_BATCH = 20;

let database: ServerDatabase;
let app: ReturnType<typeof createApp>;
let hub: { db: ServerDatabase['db']; serverId: string; hubKey: typeof hubKey };
let now: () => string;

beforeEach(async () => {
  database = await openTestDatabase();
  const wallMs = Date.parse(NOW);
  const clock = createMonotonicClock({ source: () => wallMs });
  await database.migrate(() => clock.now());
  const identity = await loadServerIdentity(database.db, SETUP_SECRET);
  hub = { db: database.db, serverId: identity.serverId, hubKey };
  now = () => clock.now();
  app = createApp({
    db: database.db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    nowMs: () => wallMs,
  });
});

afterEach(() => database.close());

const deviceId = (n: number) => `0192a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
  Promise.resolve(app.fetch(new Request(input, init)));

async function post(device: RawDevice, route: string, body: unknown) {
  const reply = await device.post(route, body);
  expect(reply.status).toBe(200);
  return reply.body;
}

const pull = (device: RawDevice, cursor: number) =>
  post(device, '/sync/pull', { cursor, limit: 500 }) as Promise<PullResponse>;

/** One device pushing its batches one after another, as the engine does. */
async function pushAll(device: RawDevice): Promise<string[]> {
  const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
  const ids: string[] = [];
  for (let batch = 0; batch < BATCHES; batch += 1) {
    const rows = [];
    for (let i = 0; i < ROWS_PER_BATCH; i += 1) {
      rows.push(
        await store.write((tx) =>
          store.repos.rawLogs.capture(tx, {
            content: `entry ${batch}.${i}`,
            source: 'desktop_text',
            capturedTz: 'UTC',
          }),
        ),
      );
    }
    await post(device, '/sync/push', {
      batchId: crypto.randomUUID(),
      changes: rows.map((row) => ({ table: 'raw_logs', row })),
    });
    ids.push(...rows.map((row) => row.id));
  }
  return ids;
}

describe.skipIf(!onPostgres)('pushes from many devices at once (Postgres)', () => {
  it('never leave a gap that a pull running alongside steps over', async () => {
    const reader = await RawDevice.paired(hub, fetch, { id: deviceId(999), now });
    const writers: RawDevice[] = [];
    for (let n = 1; n <= DEVICES; n += 1) {
      writers.push(await RawDevice.paired(hub, fetch, { id: deviceId(n), now }));
    }

    // A reader pulls with its cursor the whole time, as a device syncing alongside would.
    const seen = new Set<string>();
    let cursor = 0;
    let pushing = true;
    const reading = (async () => {
      for (let round = 0; pushing && round < 300; round += 1) {
        const page = await pull(reader, cursor);
        for (const change of page.changes) seen.add(change.row.id as string);
        cursor = page.nextCursor;
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    })();
    const pushed = (await Promise.all(writers.map(pushAll))).flat();
    pushing = false;
    await reading;

    // Then it carries on from its cursor, never from 0: a row behind the cursor is lost for good.
    for (let more = true; more; ) {
      const page = await pull(reader, cursor);
      for (const change of page.changes) seen.add(change.row.id as string);
      cursor = page.nextCursor;
      more = page.hasMore;
    }

    expect(pushed).toHaveLength(DEVICES * BATCHES * ROWS_PER_BATCH);
    expect(pushed.filter((id) => !seen.has(id))).toEqual([]);
  });
});
