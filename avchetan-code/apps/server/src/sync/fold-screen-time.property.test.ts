import { screenDays as serverDays } from '@avchetan/db/pg';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { closeWorld, DAY_MS, DEVICES, type Sim, world } from './test-world';

afterAll(closeWorld);

/**
 * Folding with several devices, at random (ADR-0043): recording, folding, deleting days and apps
 * and syncing in any order, also while a device hasn't heard of another's fold or deletion. In
 * the end every device has the same time: all that was recorded and not deleted, once.
 */

const SEED = 20261229;
const DATES = ['2027-01-01', '2027-01-02'] as const;
const APPS = ['Code.exe', 'Figma.exe'] as const;
const FAR = '2028-01-01';

type Op =
  | { kind: 'fold'; device: number }
  | { kind: 'sync'; device: number }
  | { kind: 'deleteDay'; device: number; date: number }
  | { kind: 'deleteApp'; device: number; app: number }
  | { kind: 'days' }
  | { kind: 'purge' };

const device = fc.integer({ min: 0, max: DEVICES - 1 });
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('fold' as const), device }) },
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('sync' as const), device }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('deleteDay' as const),
      device,
      date: fc.integer({ min: 0, max: DATES.length - 1 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('deleteApp' as const),
      device,
      app: fc.integer({ min: 0, max: APPS.length - 1 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'days' as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'purge' as const }) },
);

/** A device's day of one app: what is recorded and deleted as a whole. */
const keyOf = (row: { deviceId: string; loggedDate: string; app: string }) =>
  `${row.deviceId}|${row.loggedDate}|${row.app}`;

async function secondsOn({ store }: Sim): Promise<Map<string, number>> {
  const sums = new Map<string, number>();
  for (const row of await store.repos.screenTime.listBuckets(store.db, DATES[0], DATES[1])) {
    sums.set(keyOf(row), (sums.get(keyOf(row)) ?? 0) + row.activeSec);
  }
  return sums;
}

async function fold({ store }: Sim): Promise<void> {
  const { screenTime } = store.repos;
  for (const day of await screenTime.daysToFold(store.db, FAR, 10)) {
    await store.write((tx) => screenTime.foldDay(tx, day));
  }
}

async function check(ops: Op[]): Promise<void> {
  const { db, sims, purge, advance } = await world({ pageSize: 100 });
  const at = (index: number) => sims[index] as Sim;
  const expected = new Map<string, number>();
  for (const { store } of sims) {
    const parts = DATES.flatMap((loggedDate) =>
      APPS.flatMap((app) =>
        [9, 23].map((hour) => ({
          loggedDate,
          hour,
          app,
          appName: app,
          projectId: null,
          tagPaths: [],
          activeSec: hour,
          switchCount: 1,
          maxStreakSec: hour,
        })),
      ),
    );
    await store.write((tx) => store.repos.screenTime.addTime(tx, parts));
    for (const part of parts) expected.set(keyOf({ ...part, deviceId: store.deviceId }), 32);
  }
  const syncAll = async (rounds: number) => {
    for (let round = 0; round < rounds; round += 1) {
      for (const sim of sims) await sim.engine.syncNow();
    }
  };
  await syncAll(2);

  /** What a deletion took on the device it was made on is gone for everyone. */
  async function deleting(sim: Sim, remove: () => Promise<unknown>) {
    const before = await secondsOn(sim);
    await remove();
    const after = await secondsOn(sim);
    for (const key of before.keys()) if (!after.has(key)) expected.delete(key);
  }

  for (const each of ops) {
    // Two devices never act in the same millisecond.
    advance(1_000);
    if (each.kind === 'fold') await fold(at(each.device));
    else if (each.kind === 'sync') await at(each.device).engine.syncNow();
    else if (each.kind === 'days') advance(31 * DAY_MS);
    else if (each.kind === 'purge') await purge();
    else {
      const sim = at(each.device);
      const { screenTime } = sim.store.repos;
      await deleting(sim, () =>
        sim.store.write((tx) =>
          each.kind === 'deleteDay'
            ? screenTime.deleteDays(tx, DATES[each.date] as string, DATES[each.date] as string)
            : screenTime.deleteApp(tx, APPS[each.app] as string),
        ),
      );
    }
  }

  // Everyone hears everything and folds what is left.
  await syncAll(2);
  for (const sim of sims) await fold(sim);
  await syncAll(2);

  const sorted = [...expected].sort();
  for (const sim of sims) {
    expect([...(await secondsOn(sim))].sort()).toEqual(sorted);
    const rows = await sim.store.repos.screenTime.listBuckets(sim.store.db, DATES[0], DATES[1]);
    expect(rows.every((row) => row.hour === null)).toBe(true);
  }
  const onHub = (await db.select().from(serverDays)).filter((row) => !row.deletedAt);
  expect(onHub.map((row) => [keyOf(row), row.activeSec]).sort()).toEqual(sorted);
}

describe('folding with several devices, at random', () => {
  it('loses no time, counts none twice, and brings no deleted time back', async () => {
    await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 3, maxLength: 18 }), check), {
      seed: SEED,
      numRuns: 25,
    });
  }, 300_000);
});
