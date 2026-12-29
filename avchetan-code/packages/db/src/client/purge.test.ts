import { asc } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { openTestStore } from '../../testing';
import { focusBlocks, screenBuckets, syncOutbox } from '../schema/sqlite/tables';
import type { ClientStore } from './store';

const START = '2027-01-01T10:00:00.000Z';
const DAY_MS = 86_400_000;

let store: ClientStore;
let advance: (ms: number) => void;

beforeEach(async () => {
  ({ store, advance } = await openTestStore({ start: START, newId: () => crypto.randomUUID() }));
});

const record = (date: string, app = 'editor') =>
  store.write((tx) =>
    store.repos.screenTime.addTime(tx, [
      {
        loggedDate: date,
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

const focus = (date: string) =>
  store.write((tx) =>
    store.repos.screenTime.saveFocusBlock(tx, {
      loggedDate: date,
      startedAt: `${date}T09:00:00.000Z`,
      endedAt: `${date}T09:30:00.000Z`,
      activeSec: 1800,
      projectId: null,
      app: 'editor',
    }),
  );

const forget = (date: string) =>
  store.write((tx) => store.repos.screenTime.deleteDays(tx, date, date));

const buckets = () => store.db.select().from(screenBuckets).orderBy(asc(screenBuckets.loggedDate));
const dates = async () => (await buckets()).map((row) => row.loggedDate);
const waiting = async () =>
  (await store.db.select().from(syncOutbox)).filter(
    ({ tableName }) => tableName === 'screen_buckets' || tableName === 'focus_blocks',
  );

/** As after a push: the hub has everything. */
const sentAll = async () => store.sync.ackOutbox(await store.sync.listOutbox());

describe('dropPurged', () => {
  it('drops deletions older than the hub keeps, and nothing live or newer', async () => {
    await record('2027-01-01');
    await focus('2027-01-01');
    await record('2027-01-02');
    await record('2027-01-03');
    await forget('2027-01-01');
    advance(5 * DAY_MS);
    await forget('2027-01-02');
    await sentAll();

    expect(await store.sync.dropPurged('2027-01-03T00:00:00.000Z')).toBe(2);
    expect(await dates()).toEqual(['2027-01-02', '2027-01-03']);
    expect(await store.db.select().from(focusBlocks)).toEqual([]);
  });

  it('keeps a deletion the hub hasn’t had, and drops it at a later answer', async () => {
    await record('2027-01-01');
    await forget('2027-01-01');
    expect(await store.sync.dropPurged('2027-02-01T00:00:00.000Z')).toBe(0);
    await sentAll();
    // The same answer again isn't looked into.
    expect(await store.sync.dropPurged('2027-02-01T00:00:00.000Z')).toBe(0);
    expect(await store.sync.dropPurged('2027-02-02T00:00:00.000Z')).toBe(1);
  });
});

describe('purgeStandalone', () => {
  it('drops deletions after 30 days with their places in the outbox', async () => {
    await record('2027-01-01');
    await record('2027-01-02');
    await forget('2027-01-01');
    advance(30 * DAY_MS);
    expect(await store.sync.purgeStandalone()).toBe(0);
    advance(DAY_MS);
    expect(await store.sync.purgeStandalone()).toBe(1);
    expect(await dates()).toEqual(['2027-01-02']);
    expect(await waiting()).toHaveLength(1);
  });

  it('leaves everything on a device that has synced with a hub before', async () => {
    await record('2027-01-01');
    await forget('2027-01-01');
    await store.sync.setState('server_id', 'some-hub');
    advance(60 * DAY_MS);
    expect(await store.sync.purgeStandalone()).toBe(0);
    expect(await waiting()).toHaveLength(1);
  });
});

describe('a device that missed purged deletions', () => {
  it('notices only when the hub purged past where it stopped, and once', async () => {
    expect(await store.sync.noticePurge(5, 5)).toBe(false);
    expect(await store.sync.noticePurge(5, 2)).toBe(false);
    expect(await store.sync.noticePurge(9, 0)).toBe(false);
    expect(await store.sync.noticePurge(12, 8)).toBe(true);
    // Pulling everything now, from a low cursor: nothing more was missed.
    expect(await store.sync.noticePurge(12, 1)).toBe(false);
  });

  it('drops what the hub had and no longer sends, and keeps what it never had', async () => {
    await record('2027-01-01');
    await record('2027-01-02');
    await record('2027-01-03');
    await sentAll();
    await record('2027-01-04');
    const rows = await buckets();
    const stillThere = rows[1] as (typeof rows)[number];
    const unreadable = rows[2] as (typeof rows)[number];

    await store.sync.noticePurge(9, 3);
    expect(await store.sync.getState('pulled_columns')).toBe('');
    // Nothing goes until everything was pulled: the page says what the hub still has.
    expect(await buckets()).toHaveLength(4);
    await store.sync.applyPage([{ table: 'screen_buckets', row: stillThere }], 10, {
      refill: true,
      setAside: [{ table: 'screen_buckets', id: unreadable.id, row: {} }],
    });

    expect(await store.sync.dropUnconfirmed()).toBe(1);
    expect(await dates()).toEqual(['2027-01-02', '2027-01-03', '2027-01-04']);
    expect(await store.sync.dropUnconfirmed()).toBe(0);
  });
});
