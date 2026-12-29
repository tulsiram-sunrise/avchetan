import { newId } from '@avchetan/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { screenBuckets, screenDays, syncOutbox } from '../../schema/sqlite/tables';
import type { ClientStore } from '../store';
import type { ScreenBucket, ScreenTimeAdd } from './screen-time';

const OLD = '2026-09-01';
const NEXT = '2026-09-02';
const RECENT = '2026-12-18';
const BEFORE = '2026-12-01';
const PROJECT = '01900000-0000-7000-8000-0000000000aa';
const OTHER_DEVICE = newId();

let store: ClientStore;
let advance: (ms: number) => void;
beforeEach(async () => {
  ({ store, advance } = await openTestStore({
    start: '2026-09-01T10:00:00.000Z',
    newId: () => crypto.randomUUID(),
  }));
});

const part = (over: Partial<ScreenTimeAdd> = {}): ScreenTimeAdd => ({
  loggedDate: OLD,
  hour: 9,
  app: 'Code.exe',
  appName: 'Visual Studio Code',
  projectId: null,
  tagPaths: [],
  activeSec: 600,
  switchCount: 2,
  maxStreakSec: 300,
  ...over,
});
const add = (...parts: ScreenTimeAdd[]) =>
  store.write((tx) => store.repos.screenTime.addTime(tx, parts));
const fold = (day = OLD) => store.write((tx) => store.repos.screenTime.foldDay(tx, day));
const read = (day = OLD) => store.repos.screenTime.listBuckets(store.db, day, day);
const hourRows = () => store.db.select().from(screenBuckets);
const dayRows = () => store.db.select().from(screenDays);
const DAY_MS = 86_400_000;

/** As a pull does: another device's change to these hours, which wins if it is newer. */
async function pullHours(rows: ScreenBucket[], change: Partial<ScreenBucket>) {
  for (const row of rows) {
    await store.sync.applyPage([{ table: 'screen_buckets', row: { ...row, ...change } }], 1);
  }
}

describe('foldDay', () => {
  it('makes one row per app, project and name, with the late parts apart', async () => {
    await add(
      part({ hour: 2, activeSec: 100, tagPaths: ['work'] }),
      part({ hour: 9, app: 'CODE.EXE', maxStreakSec: 500, tagPaths: ['deep'] }),
      part({ hour: 23, activeSec: 50 }),
      part({ projectId: PROJECT, activeSec: 70 }),
      part({ contextName: 'client-site', activeSec: 80 }),
    );

    expect(await fold()).toEqual({ hours: 5, rows: 3 });

    const rows = await read();
    expect(rows.map((row) => row.hour)).toEqual([null, null, null]);
    expect(rows.find((row) => !row.projectId && !row.contextName)).toMatchObject({
      app: 'Code.exe',
      activeSec: 750,
      eveningSec: 50,
      morningSec: 100,
      switchCount: 6,
      maxStreakSec: 500,
      tagPaths: ['work', 'deep'],
      deviceId: store.deviceId,
    });
    expect(rows.find((row) => row.projectId)?.activeSec).toBe(70);
    expect(rows.find((row) => row.contextName)?.activeSec).toBe(80);
  });

  it('leaves the hours deleted and blank, and queues both', async () => {
    await add(part());
    await store.sync.ackOutbox(await store.sync.listOutbox());

    await fold();

    const [hour] = await hourRows();
    expect(hour).toMatchObject({ app: '', appName: '', activeSec: 0 });
    expect(hour?.deletedAt).not.toBeNull();
    const queued = await store.db.select().from(syncOutbox);
    expect(queued.map((row) => row.tableName).filter((name) => name.startsWith('screen_'))).toEqual(
      expect.arrayContaining(['screen_days', 'screen_buckets']),
    );
  });

  it('folds only this device’s days before the date, oldest first', async () => {
    await add(part({ loggedDate: NEXT }), part(), part({ loggedDate: RECENT }));
    const [row] = await hourRows();
    await pullHours([row as ScreenBucket], {
      id: newId(),
      deviceId: OTHER_DEVICE,
      updatedByDevice: OTHER_DEVICE,
      loggedDate: '2026-08-01',
    });
    const { daysToFold } = store.repos.screenTime;

    expect(await daysToFold(store.db, BEFORE, 5)).toEqual([OLD, NEXT]);
    expect(await daysToFold(store.db, BEFORE, 1)).toEqual([OLD]);
  });

  it('deletes hours that turn up again, and never adds them twice', async () => {
    await add(part());
    const old = await hourRows();
    await fold();
    // A hub restored from a backup sends the hour as it was.
    await store.db.delete(screenBuckets);
    await pullHours(old, {});
    expect(await read()).toHaveLength(2);

    expect(await fold()).toEqual({ hours: 1, rows: 0 });

    expect((await read()).map((row) => row.activeSec)).toEqual([600]);
  });

  it('deletes them even when the folded day was deleted and purged', async () => {
    await add(part());
    const old = await hourRows();
    await fold();
    await store.db.delete(screenBuckets);
    await store.db.delete(screenDays);
    await pullHours(old, {});

    await fold();

    expect(await read()).toEqual([]);
  });

  it('adds time recorded after a wrong clock had the day folded', async () => {
    await add(part());
    await fold();
    advance(60_000);
    await add(part({ activeSec: 40 }), part({ app: 'Figma.exe', activeSec: 30 }));

    await fold();

    const rows = await read();
    expect(rows.map((row) => [row.app, row.hour, row.activeSec])).toEqual([
      ['Code.exe', null, 640],
      ['Figma.exe', null, 30],
    ]);
  });
});

describe('a deletion on another device', () => {
  const deletion = (at: string): Partial<ScreenBucket> => ({
    app: '',
    appName: '',
    activeSec: 0,
    deletedAt: at,
    updatedAt: at,
    updatedByDevice: OTHER_DEVICE,
  });

  it('wins over the fold, though it was made before it', async () => {
    await add(part(), part({ app: 'Figma.exe' }));
    const code = (await hourRows()).filter((row) => row.app === 'Code.exe');
    advance(DAY_MS);
    const deletedAt = store.clock.now();
    advance(DAY_MS);
    await fold();

    await pullHours(code, deletion(deletedAt));

    expect((await read()).map((row) => row.app)).toEqual(['Figma.exe']);
    const blank = (await dayRows()).find((row) => row.deletedAt);
    expect(blank).toMatchObject({ app: '', appName: '', activeSec: 0, morningSec: 0 });
  });

  it('keeps time given a project on a device that was away for months', async () => {
    await add(part(), part({ app: 'Figma.exe', activeSec: 30 }));
    const code = (await hourRows()).filter((row) => row.app === 'Code.exe');
    advance(DAY_MS);
    const movedAt = store.clock.now();
    advance(DAY_MS);
    await fold();

    await pullHours(code, deletion(movedAt));
    await pullHours(code, {
      id: newId(),
      projectId: PROJECT,
      updatedAt: movedAt,
      updatedByDevice: OTHER_DEVICE,
    });
    await fold();

    expect((await read()).map((row) => [row.hour, row.projectId, row.activeSec])).toEqual([
      [null, PROJECT, 600],
      [null, null, 30],
    ]);
  });

  it('leaves the time that was not deleted, when only some hours went before the fold', async () => {
    // Hours given a project from the phone, while this one was still going.
    await add(part({ hour: 9 }), part({ hour: 10, activeSec: 90 }));
    const nine = (await hourRows()).filter((row) => row.hour === 9);
    advance(60_000);
    await pullHours(nine, deletion(store.clock.now()));
    await fold();

    // The hub sends the deletion again (a pull of everything).
    await pullHours(
      (await hourRows()).filter((row) => row.hour === 9),
      {},
    );

    expect((await read()).map((row) => row.activeSec)).toEqual([90]);
  });
});

describe('reads and deletes over both tables', () => {
  it('gives the same totals before and after', async () => {
    await add(
      part({ hour: 1, projectId: PROJECT }),
      part({ hour: 23 }),
      part({ loggedDate: NEXT, hour: 2, projectId: PROJECT }),
    );
    const { screenTime } = store.repos;
    const totals = async () => [
      await screenTime.dailyTotals(store.db, { from: OLD, to: NEXT }),
      await screenTime.projectSeconds(store.db, PROJECT, NEXT),
    ];
    const before = await totals();

    // The night then has its evening in days and its morning in hours.
    await fold();

    expect(await totals()).toEqual(before);
  });

  it('deletes and blanks folded days by date and by app', async () => {
    await add(part(), part({ app: 'Figma.exe' }), part({ loggedDate: NEXT }));
    await fold();
    await fold(NEXT);

    const { screenTime } = store.repos;
    const app = await store.write((tx) => screenTime.deleteApp(tx, 'code.EXE'));
    expect(app.buckets).toBe(2);
    expect((await read()).map((row) => row.app)).toEqual(['Figma.exe']);

    const day = await store.write((tx) => screenTime.deleteDays(tx, OLD, OLD));
    expect(day.buckets).toBe(1);
    expect(await store.db.select().from(screenDays).where(eq(screenDays.app, ''))).toHaveLength(3);
  });
});
