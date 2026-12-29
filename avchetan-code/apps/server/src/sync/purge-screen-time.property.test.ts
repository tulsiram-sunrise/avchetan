import { devices, PG_SYNCED_TABLES, screenBuckets as serverBuckets } from '@avchetan/db/pg';
import { type ClientStore, screenBuckets } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import { createSyncEngine, type SyncEngine } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import { eq, getTableName, isNull, sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { pairStore, SETUP_SECRET } from '../test-devices';
import { purgeScreenTime } from './purge-screen-time';

/**
 * The purge with several devices, at random (ADR-0043): recording, deleting, syncing, weeks
 * passing, purging and removing a device in any order. Deleted time must never come back, on the
 * hub or on any device still paired, and once everyone has synced no old deletion is left.
 */

const URL = 'https://hub.test';
const START = '2027-01-01T10:00:00.000Z';
const DAY_MS = 86_400_000;
/** Fixed, so a failure can be replayed; fast-check prints the shrunk case. */
const SEED = 20261229;
const DEVICES = 3;
const DATES = ['2027-01-01', '2027-01-02'] as const;

type Sim = { store: ClientStore; engine: SyncEngine; advance: (ms: number) => void };

type Op =
  | { kind: 'record'; device: number; date: number }
  | { kind: 'delete'; device: number; date: number }
  | { kind: 'sync'; device: number }
  | { kind: 'days'; days: number }
  | { kind: 'purge' }
  | { kind: 'remove' };

const device = fc.integer({ min: 0, max: DEVICES - 1 });
const date = fc.integer({ min: 0, max: DATES.length - 1 });
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('record' as const), device, date }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('delete' as const), device, date }) },
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('sync' as const), device }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('days' as const),
      days: fc.integer({ min: 15, max: 40 }),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: 'purge' as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'remove' as const }) },
);

let database: ServerDatabase | undefined;
afterAll(() => database?.close());

/** A fresh hub with paired devices, over one database emptied between runs. */
async function world() {
  let nowMs = Date.parse(START);
  if (!database) {
    database = await openTestDatabase();
    await database.migrate(() => START);
  }
  const { db } = database;
  const tables = [...Object.values(PG_SYNCED_TABLES).map(getTableName), getTableName(devices)];
  await db.execute(sql.raw(`truncate table ${tables.map((name) => `"${name}"`).join(', ')}`));
  const identity = await loadServerIdentity(db, SETUP_SECRET);
  const clock = createMonotonicClock({ source: () => nowMs });
  const hubKey = newKeyPair();
  const app = createApp({
    db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    nowMs: () => nowMs,
  });
  const sims: Sim[] = [];
  for (let index = 0; index < DEVICES; index += 1) {
    const { store, advance } = await openTestStore({
      start: START,
      newId: () => crypto.randomUUID(),
    });
    const secrets = new MemorySecretStore();
    await pairStore({ db, serverId: identity.serverId, hubKey }, store, secrets, { urls: [URL] });
    const engine = createSyncEngine({
      store,
      fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: { name: 'Test', platform: 'windows', extractionMode: 'self' },
    });
    sims.push({ store, engine, advance });
  }
  return {
    db,
    sims,
    purge: () => purgeScreenTime(db, identity.serverId, clock.now()),
    advance(ms: number) {
      nowMs += ms;
      for (const sim of sims) sim.advance(ms);
    },
  };
}

const liveOn = async ({ store }: Sim) =>
  (
    await store.db
      .select({ id: screenBuckets.id })
      .from(screenBuckets)
      .where(isNull(screenBuckets.deletedAt))
  )
    .map(({ id }) => id)
    .sort();

async function check(ops: Op[]): Promise<void> {
  const { db, sims, purge, advance } = await world();
  /** The last device can be removed; it then neither syncs nor counts. */
  let paired = sims;
  const recorded = new Set<string>();
  const deleted = new Set<string>();

  const run: { [K in Op['kind']]: (op: Extract<Op, { kind: K }>) => Promise<unknown> } = {
    async record({ device: index, date: day }) {
      const { store } = sims[index] as Sim;
      // Every bucket its own app, so recording never starts a deleted one again.
      const app = `app-${recorded.size}`;
      const [row] = await store.write((tx) =>
        store.repos.screenTime.addTime(tx, [
          {
            loggedDate: DATES[day] as string,
            hour: 9,
            app,
            appName: app,
            projectId: null,
            tagPaths: [],
            activeSec: 60,
            switchCount: 1,
            maxStreakSec: 60,
          },
        ]),
      );
      if (row) recorded.add(row.id);
    },
    async delete({ device: index, date: day }) {
      const sim = sims[index] as Sim;
      // A removed device's own deletions reach nobody.
      if (!paired.includes(sim)) return;
      const before = await liveOn(sim);
      const at = DATES[day] as string;
      await sim.store.write((tx) => sim.store.repos.screenTime.deleteDays(tx, at, at));
      const after = new Set(await liveOn(sim));
      for (const id of before) if (!after.has(id)) deleted.add(id);
    },
    async sync({ device: index }) {
      const sim = sims[index] as Sim;
      if (paired.includes(sim)) await sim.engine.syncNow();
    },
    days: async ({ days }) => advance(days * DAY_MS),
    purge,
    async remove() {
      const last = sims[DEVICES - 1] as Sim;
      // What only it held or deleted goes with it, so it hands that over first.
      if (paired.includes(last)) await last.engine.syncNow();
      paired = sims.slice(0, DEVICES - 1);
      await db.update(devices).set({ removedAt: START }).where(eq(devices.id, last.store.deviceId));
    },
  };
  // Everyone starts with everyone's time, so a deletion always has a live row to miss.
  for (let index = 0; index < DEVICES; index += 1) {
    await run.record({ kind: 'record', device: index, date: index % DATES.length });
  }
  for (let round = 0; round < 2; round += 1) {
    for (const sim of sims) await sim.engine.syncNow();
  }
  for (const each of ops) await run[each.kind](each as never);

  // Twice around brings everyone level; once more tells the hub they hold it.
  for (let round = 0; round < 3; round += 1) {
    for (const sim of paired) await sim.engine.syncNow();
  }
  advance(31 * DAY_MS);
  await purge();
  for (const sim of paired) await sim.engine.syncNow();

  const onHub = await db
    .select({ id: serverBuckets.id, deletedAt: serverBuckets.deletedAt })
    .from(serverBuckets);
  // Only live rows are left on the hub, and none of them was ever deleted.
  expect(onHub.filter((row) => row.deletedAt !== null)).toEqual([]);
  const live = onHub.map((row) => row.id).sort();
  expect(live.filter((id) => deleted.has(id))).toEqual([]);
  for (const sim of paired) expect(await liveOn(sim)).toEqual(live);
}

describe('the purge of deleted screen time, at random', () => {
  it('never brings deleted time back, and leaves no old deletion once everyone has synced', async () => {
    await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 5, maxLength: 25 }), check), {
      seed: SEED,
      numRuns: 40,
    });
  }, 300_000);
});
