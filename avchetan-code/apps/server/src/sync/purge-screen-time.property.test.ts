import {
  devices,
  PG_SYNCED_TABLES,
  screenBuckets as serverBuckets,
  serverMeta,
} from '@avchetan/db/pg';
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
 * The purge with several devices, at random (ADR-0043): recording, deleting, syncing (also cut
 * short), weeks passing, purging, a device removed and paired again, in any order. Deleted time
 * must never come back and no other time may be lost, on the hub or any device. Once everyone has
 * synced, no old deletion is left anywhere.
 */

const URL = 'https://hub.test';
const START = '2027-01-01T10:00:00.000Z';
const DAY_MS = 86_400_000;
const LAST = 2;
/** Fixed, so a failure can be replayed; fast-check prints the shrunk case. */
const SEED = 20261229;
const DEVICES = LAST + 1;
const DATES = ['2027-01-01', '2027-01-02'] as const;

type Sim = {
  store: ClientStore;
  engine: SyncEngine;
  advance: (ms: number) => void;
  /** Pages it still gets before the connection breaks. */
  pullsLeft: number;
};

type Op =
  | { kind: 'record'; device: number; date: number }
  | { kind: 'delete'; device: number; date: number }
  /** `pulls`: the connection breaks after so many pages; null is a whole sync. */
  | { kind: 'sync'; device: number; pulls: number | null }
  | { kind: 'days'; days: number }
  | { kind: 'purge' }
  | { kind: 'remove' }
  | { kind: 'pairAgain' }
  /** Removed, a day deleted elsewhere and purged, then paired again: too rare by chance. */
  | { kind: 'away'; date: number };

const device = fc.integer({ min: 0, max: DEVICES - 1 });
const date = fc.integer({ min: 0, max: DATES.length - 1 });
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('record' as const), device, date }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('delete' as const), device, date }) },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('sync' as const),
      device,
      pulls: fc.option(fc.integer({ min: 0, max: 3 }), { freq: 3 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('days' as const),
      days: fc.integer({ min: 15, max: 40 }),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: 'purge' as const }) },
  { weight: 2, arbitrary: fc.constant({ kind: 'remove' as const }) },
  { weight: 2, arbitrary: fc.constant({ kind: 'pairAgain' as const }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('away' as const), date }) },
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
  await db.update(serverMeta).set({ screenPurgedBefore: null, screenPurgedThrough: null });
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
    const sim = { store, advance, pullsLeft: Number.POSITIVE_INFINITY } as Sim;
    sim.engine = createSyncEngine({
      store,
      fetch: async (input, init) => {
        if (String(input).endsWith('/sync/pull')) {
          if (sim.pullsLeft === 0) throw new TypeError('fetch failed');
          sim.pullsLeft -= 1;
        }
        return app.fetch(new Request(input, init));
      },
      // Small pages, so a pull of everything takes several.
      pullPageSize: 4,
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: { name: 'Test', platform: 'windows', extractionMode: 'self' },
    });
    sims.push(sim);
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

const byId = <T extends { id: string }>(rows: T[]) => rows.sort((a, b) => (a.id < b.id ? -1 : 1));

async function check(ops: Op[]): Promise<void> {
  const { db, sims, purge, advance } = await world();
  const recorded = new Set<string>();
  const deleted = new Set<string>();

  const lastDevice = sims[LAST] as Sim;
  const setRemoved = (removedAt: string | null) =>
    db.update(devices).set({ removedAt }).where(eq(devices.id, lastDevice.store.deviceId));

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
      const before = await liveOn(sim);
      const at = DATES[day] as string;
      await sim.store.write((tx) => sim.store.repos.screenTime.deleteDays(tx, at, at));
      const after = new Set(await liveOn(sim));
      for (const id of before) if (!after.has(id)) deleted.add(id);
    },
    async sync({ device: index, pulls }) {
      const sim = sims[index] as Sim;
      sim.pullsLeft = pulls ?? Number.POSITIVE_INFINITY;
      await sim.engine.syncNow();
      sim.pullsLeft = Number.POSITIVE_INFINITY;
    },
    days: async ({ days }) => advance(days * DAY_MS),
    purge,
    remove: () => setRemoved(START),
    // What pairing leaves on the hub; the device keeps its data and its place in the pull.
    pairAgain: () => setRemoved(null),
    async away({ date: day }) {
      await run.remove({ kind: 'remove' });
      await run.delete({ kind: 'delete', device: 0, date: day });
      for (const index of [0, 1, 0, 1])
        await run.sync({ kind: 'sync', device: index, pulls: null });
      advance(31 * DAY_MS);
      await purge();
      await run.pairAgain({ kind: 'pairAgain' });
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

  await setRemoved(null);
  // Twice around brings everyone level; once more tells the hub they hold it.
  for (let round = 0; round < 3; round += 1) {
    for (const sim of sims) await sim.engine.syncNow();
  }
  advance(31 * DAY_MS);
  await purge();
  for (const sim of sims) await sim.engine.syncNow();

  // Everywhere exactly what was recorded and not deleted, and no deletion left.
  const expected = [...recorded]
    .filter((id) => !deleted.has(id))
    .sort()
    .map((id) => ({ id, deletedAt: null }));
  const onHub = await db
    .select({ id: serverBuckets.id, deletedAt: serverBuckets.deletedAt })
    .from(serverBuckets);
  expect(byId(onHub)).toEqual(expected);
  for (const { store } of sims) {
    const held = await store.db
      .select({ id: screenBuckets.id, deletedAt: screenBuckets.deletedAt })
      .from(screenBuckets);
    expect(byId(held)).toEqual(expected);
  }
}

describe('the purge of deleted screen time, at random', () => {
  it('never brings deleted time back, loses no other time, and leaves no old deletion', async () => {
    await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 5, maxLength: 25 }), check), {
      seed: SEED,
      numRuns: 40,
    });
  }, 300_000);
});
