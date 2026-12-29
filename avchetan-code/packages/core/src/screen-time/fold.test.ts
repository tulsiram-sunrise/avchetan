import { type ClientStore, isHourRow, type ScreenTimeAdd } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays, type LocalDate } from '@avchetan/shared';
import { ManualScheduler } from '@avchetan/shared/testing';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { dayScreenTimeQuery } from '../queries/screen-time';
import { SCREEN_TREND_KEYS, screenDayFacts, screenTrendPoints } from './daily';
import { screenTotals } from './facts';
import { foldScreenTime, startScreenTimeFolding } from './fold';

vi.setConfig({ testTimeout: 60_000 });

const FIRST = '2026-06-01' as LocalDate;
const DAYS = 4;
const LAST = addDays(FIRST, DAYS - 1);
/** On this day only the first day is older than 90 days, and so on. */
const foldsUpTo = (day: number) => addDays(FIRST, day + 91);
const PROJECT = '01900000-0000-7000-8000-0000000000aa';
const OTHER_DEVICE = '01900000-0000-7000-8000-0000000000bb';

const part = (over: Partial<ScreenTimeAdd> = {}): ScreenTimeAdd => ({
  loggedDate: FIRST,
  hour: 9,
  app: 'Code.exe',
  appName: 'Visual Studio Code',
  projectId: null,
  tagPaths: [],
  activeSec: 600,
  switchCount: 1,
  maxStreakSec: 300,
  ...over,
});
const add = (store: ClientStore, parts: ScreenTimeAdd[]) =>
  store.write((tx) => store.repos.screenTime.addTime(tx, parts));
const open = async () => (await openTestStore({ newId: () => crypto.randomUUID() })).store;

/** Without what may change: the order of equal times, and which spelling of an app is shown. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(plain).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, plain(each)]));
  }
  return typeof value === 'string' ? value.toLowerCase() : value;
}

/** Everything the app says about these days, but the hour bars. */
async function everythingSaid(store: ClientStore) {
  const days = Array.from({ length: DAYS }, (_, index) => addDays(FIRST, index));
  const cards = [];
  for (const day of days) {
    const {
      hours: _hours,
      hoursFolded: _folded,
      ...card
    } = await dayScreenTimeQuery(store, day).queryFn();
    cards.push(card);
  }
  return plain({
    cards: Object.fromEntries(cards.map((card, index) => [index, card])),
    totals: await screenTotals(store, FIRST, LAST),
    // A period that starts or ends inside the folded days: its nights cross the edge.
    middle: await screenTotals(store, addDays(FIRST, 1), addDays(FIRST, 2)),
    total: await screenTrendPoints(store, SCREEN_TREND_KEYS.total, FIRST, LAST),
    late: await screenTrendPoints(store, SCREEN_TREND_KEYS.late, FIRST, LAST),
    facts: [...(await screenDayFacts(store, FIRST, LAST))],
    project: await store.repos.screenTime.projectSeconds(store.db, PROJECT, addDays(FIRST, 2)),
  });
}

const randomPart = fc.record({
  day: fc.integer({ min: 0, max: DAYS - 1 }),
  hour: fc.oneof(fc.constantFrom(0, 3, 4, 22, 23), fc.integer({ min: 0, max: 23 })),
  app: fc.constantFrom('Code.exe', 'CODE.EXE', 'Figma.exe', 'com.slack'),
  projectId: fc.constantFrom(null, PROJECT),
  contextName: fc.constantFrom(null, 'client-site', 'garden'),
  activeSec: fc.integer({ min: 1, max: 3600 }),
  /** The phone's: not this device's to fold. */
  elsewhere: fc.boolean(),
});

describe('folding old screen time', () => {
  it('changes nothing the app says, however many of the days are folded', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(randomPart, { minLength: 1, maxLength: 25 }),
        fc.integer({ min: 0, max: DAYS - 1 }),
        async (parts, upTo) => {
          const store = await open();
          const other = await open();
          for (const { day, elsewhere, ...fields } of parts) {
            await add(elsewhere ? other : store, [
              part({ ...fields, loggedDate: addDays(FIRST, day), appName: fields.app.slice(0, 4) }),
            ]);
          }
          const fromOther = await other.repos.screenTime.listBuckets(other.db, FIRST, LAST);
          const page = fromOther
            .filter(isHourRow)
            .map((row) => ({ table: 'screen_buckets' as const, row }));
          if (page.length > 0) await store.sync.applyPage(page, 1);
          const before = await everythingSaid(store);

          await foldScreenTime(store, foldsUpTo(upTo));

          expect(await everythingSaid(store)).toEqual(before);
          const left = await store.repos.screenTime.listBuckets(
            store.db,
            FIRST,
            addDays(FIRST, upTo),
          );
          expect(
            left.filter((row) => row.hour !== null && row.deviceId === store.deviceId),
          ).toEqual([]);
        },
      ),
      { seed: 20261229, numRuns: 60 },
    );
  });

  it('keeps the hours of the last 90 days', async () => {
    const store = await open();
    await add(store, [part()]);

    expect(await foldScreenTime(store, addDays(FIRST, 90))).toEqual({
      changed: false,
      more: false,
    });
    expect((await dayScreenTimeQuery(store, FIRST).queryFn()).hoursFolded).toBe(false);

    expect(await foldScreenTime(store, addDays(FIRST, 91))).toEqual({ changed: true, more: false });
    expect((await dayScreenTimeQuery(store, FIRST).queryFn()).hoursFolded).toBe(true);
  });

  it('waits for a pull on a device that syncs', async () => {
    const { store, advance } = await openTestStore({ newId: () => crypto.randomUUID() });
    await add(store, [part()]);
    await store.sync.setStates({ server_id: 'hub', last_pull_at: store.clock.now() });
    advance(25 * 60 * 60_000);
    expect(await foldScreenTime(store, foldsUpTo(0))).toEqual({ changed: false, more: true });

    await store.sync.setState('last_pull_at', store.clock.now());
    expect(await foldScreenTime(store, foldsUpTo(0))).toEqual({ changed: true, more: false });
  });

  it('says so on a day another device still has in hours', async () => {
    const store = await open();
    await add(store, [part()]);
    await foldScreenTime(store, foldsUpTo(0));
    const other = await open();
    await add(other, [part({ app: 'com.slack' })]);
    const rows = await other.repos.screenTime.listBuckets(other.db, FIRST, FIRST);
    await store.sync.applyPage(
      rows
        .filter(isHourRow)
        .map((row) => ({ table: 'screen_buckets', row: { ...row, deviceId: OTHER_DEVICE } })),
      1,
    );

    const day = await dayScreenTimeQuery(store, FIRST).queryFn();

    expect(day.hoursFolded).toBe(true);
    expect(day.totalSec).toBe(1200);
  });

  it('folds a few days at each check until none is left, then waits for the next day', async () => {
    const store = await open();
    await add(
      store,
      Array.from({ length: 7 }, (_, index) => part({ loggedDate: addDays(FIRST, index) })),
    );
    let today = addDays(FIRST, 200);
    const scheduler = new ManualScheduler();
    const onFolded = vi.fn();
    startScreenTimeFolding({ store, scheduler, today: () => today, onFolded });
    const daysLeft = async () =>
      (await store.repos.screenTime.daysToFold(store.db, today, 20)).length;

    await vi.waitFor(() => expect(onFolded).toHaveBeenCalledTimes(1));
    expect(await daysLeft()).toBe(2);
    await vi.waitFor(async () => {
      scheduler.advance(60_000);
      expect(await daysLeft()).toBe(0);
    });
    await vi.waitFor(() => expect(onFolded).toHaveBeenCalledTimes(2));

    // Hours that turn up again are looked for the next day.
    await add(store, [part({ app: 'Figma.exe' })]);
    today = addDays(today, 1);
    await vi.waitFor(async () => {
      scheduler.advance(60_000);
      expect(await daysLeft()).toBe(0);
    });
  });
});
