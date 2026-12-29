import { devices, PG_SYNCED_TABLES, serverMeta } from '@avchetan/db/pg';
import { type ClientStore, screenBuckets } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import { createSyncEngine, type SyncEngine } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import { getTableName, isNull, sql } from 'drizzle-orm';
import { createApp } from '../app';
import { loadServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { pairStore, SETUP_SECRET } from '../test-devices';
import { purgeScreenTime } from './purge-screen-time';

/** A hub with several real devices, for the property tests of screen time's purge and folding. */

const URL = 'https://hub.test';
export const START = '2027-01-01T10:00:00.000Z';
export const DAY_MS = 86_400_000;
export const LAST = 2;
export const DEVICES = LAST + 1;

export type Sim = {
  store: ClientStore;
  engine: SyncEngine;
  advance: (ms: number) => void;
  /** Pages it still gets before the connection breaks. */
  pullsLeft: number;
};

let database: ServerDatabase | undefined;
export const closeWorld = () => database?.close();

/** A fresh hub with paired devices, over one database emptied between runs. */
export async function world({ pageSize }: { pageSize: number }) {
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
      pullPageSize: pageSize,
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

export const liveOn = async ({ store }: Sim) =>
  (
    await store.db
      .select({ id: screenBuckets.id })
      .from(screenBuckets)
      .where(isNull(screenBuckets.deletedAt))
  )
    .map(({ id }) => id)
    .sort();
