import type { ScreenGoalFields, ScreenTimeAdd } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { GOALS_NOTIFIED_SETTING, takeGoalNotices } from './goal-notices';

const TODAY = '2026-12-28';
const YOUTUBE = 'com.google.android.youtube';

const part = (app: string, appName: string, minutes: number, over = {}): ScreenTimeAdd => ({
  loggedDate: TODAY,
  hour: 9,
  app,
  appName,
  projectId: null,
  contextName: null,
  tagPaths: [],
  activeSec: minutes * 60,
  switchCount: 0,
  maxStreakSec: minutes * 60,
  ...over,
});
const youtube = (minutes: number, over = {}) => part(YOUTUBE, 'YouTube', minutes, over);
const code = (minutes: number) => part('Code.exe', 'Visual Studio Code', minutes);

const LIMIT: ScreenGoalFields = {
  subject: 'app',
  app: YOUTUBE,
  appName: 'YouTube',
  direction: 'at_most',
  minutes: 30,
  notify: true,
};
const TOTAL: ScreenGoalFields = {
  subject: 'total',
  devices: 'all',
  direction: 'at_least',
  minutes: 60,
  notify: true,
};

async function setUp(...goals: ScreenGoalFields[]) {
  const { store } = await openTestStore({ start: `${TODAY}T09:00:00.000Z` });
  await store.write(async (tx) => {
    for (const goal of goals) await store.repos.screenGoals.save(tx, goal);
  });
  const add = (...added: ScreenTimeAdd[]) =>
    store.write((tx) => store.repos.screenTime.addTime(tx, added));
  const take = (added: ScreenTimeAdd[], hideNames = false, today = TODAY) =>
    takeGoalNotices(store, { added, today, hideNames });
  /** As a recorder does: written first, then checked. */
  const record = async (added: ScreenTimeAdd[], hideNames = false) => {
    await add(...added);
    return take(added, hideNames);
  };
  return { store, add, take, record };
}

describe('goal notifications', () => {
  it('tells once a day when a limit is passed, not when it is only met', async () => {
    const { record } = await setUp(LIMIT);
    expect(await record([youtube(30)])).toEqual([]);
    expect(await record([youtube(4)])).toEqual(['YouTube: 34 min today, over your 30 min']);
    expect(await record([youtube(5)])).toEqual([]);
  });

  it('tells again the next day, and keeps no older marks', async () => {
    const { store, add, take, record } = await setUp(LIMIT);
    await record([youtube(40)]);
    const next = [youtube(31, { loggedDate: '2026-12-29' })];
    await add(...next);
    expect(await take(next, false, '2026-12-29')).toHaveLength(1);
    expect(Object.values(await GOALS_NOTIFIED_SETTING.load(store.db))).toEqual(['2026-12-29']);
  });

  it('tells when a goal is reached', async () => {
    const { record } = await setUp(TOTAL);
    expect(await record([code(180)])).toEqual(['All screens: 3 h today, goal reached']);
  });

  it('counts the other devices’ time, but tells only where new time counts toward it', async () => {
    const { add, record } = await setUp(LIMIT, TOTAL);
    // Came by sync: over the limit before this device recorded anything.
    await add(youtube(45, { hour: 8 }));
    // The PC's own time counts toward the total alone.
    expect(await record([code(20)])).toEqual(['All screens: 1 h 5 min today, goal reached']);
    expect(await record([youtube(1)])).toEqual(['YouTube: 46 min today, over your 30 min']);
  });

  it('says nothing for yesterday’s last minutes', async () => {
    const { record } = await setUp(LIMIT);
    expect(await record([youtube(50, { loggedDate: '2026-12-27' })])).toEqual([]);
  });

  it('says nothing with the switch off, as it is to begin with', async () => {
    const { notify: _off, ...quiet } = LIMIT;
    const { record } = await setUp(quiet);
    expect(await record([youtube(50)])).toEqual([]);
  });

  it('names nothing while the app lock is on, and says the same thing once', async () => {
    const second: ScreenGoalFields = { ...TOTAL, direction: 'at_most', minutes: 40 };
    const { record } = await setUp(LIMIT, second);
    expect(await record([youtube(50)], true)).toEqual(['A screen time goal was passed']);
  });

  it('tells once when two checks run at the same time', async () => {
    const { add, take } = await setUp(LIMIT);
    await add(youtube(40));
    const both = await Promise.all([take([youtube(40)]), take([youtube(40)])]);
    expect(both.flat()).toHaveLength(1);
  });
});
