import type { ScreenGoal, ScreenGoalFields } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteContext } from '../writes/actions';
import { screenGoalProgress } from './goals';

const DAY = '2026-12-28';

const goal = (over: Partial<Record<keyof ScreenGoal, unknown>>) =>
  ({
    id: 'goal',
    subject: 'total',
    app: null,
    appName: null,
    projectId: null,
    devices: 'all',
    direction: 'at_most',
    minutes: 30,
    ...over,
  }) as ScreenGoal;

const time = (app: string, appName: string, minutes: number, projectId: string | null = null) => ({
  loggedDate: DAY,
  app,
  appName,
  projectId,
  activeSec: minutes * 60,
});

const BUCKETS = [
  time('slack.exe', 'Slack', 20, 'eng'),
  time('com.Slack', 'Slack', 15),
  time('Code.exe', 'Visual Studio Code', 60, 'eng'),
  time('com.google.android.youtube', 'YouTube', 34),
  { ...time('com.google.android.youtube', 'YouTube', 50), loggedDate: '2026-12-29' },
];
const PROJECTS = [{ id: 'eng', name: 'Engineering' }];

const progress = (over: Parameters<typeof goal>[0]) =>
  screenGoalProgress(DAY, [goal(over)], BUCKETS, PROJECTS)[0];
const minutesOf = (over: Parameters<typeof goal>[0]) => (progress(over)?.activeSec ?? 0) / 60;

describe('screenGoalProgress', () => {
  it('counts a PC program and the phone’s app of the same name', () => {
    const slack = { subject: 'app', appName: 'Slack' };
    expect(minutesOf({ ...slack, app: 'Slack.exe' })).toBe(35);
    // The other way round it is only the phone's: a package name says nothing about a program.
    expect(minutesOf({ ...slack, app: 'com.slack' })).toBe(15);
  });

  it('counts a project on every device, and only that day', () => {
    expect(progress({ subject: 'project', projectId: 'eng' })).toMatchObject({
      name: 'Engineering',
      activeSec: 80 * 60,
    });
    const youtube = { subject: 'app', app: 'com.google.android.youtube', appName: 'YouTube' };
    expect(progress(youtube)).toMatchObject({ name: 'YouTube', activeSec: 34 * 60 });
  });

  it('counts all screens, only the PCs or only the phone', () => {
    expect(minutesOf({ devices: 'all' })).toBe(129);
    expect(minutesOf({ devices: 'pc' })).toBe(80);
    expect(minutesOf({ devices: 'phone' })).toBe(49);
  });

  it('is passed only once it is over, and reached as soon as it is met', () => {
    const state = (direction: string, minutes: number) => progress({ direction, minutes })?.state;
    expect([130, 129, 128].map((minutes) => state('at_most', minutes))).toEqual([
      'within',
      'within',
      'passed',
    ]);
    expect([130, 129, 128].map((minutes) => state('at_least', minutes))).toEqual([
      'under_way',
      'reached',
      'reached',
    ]);
  });

  it('shows a goal with no time yet', () => {
    expect(progress({ subject: 'app', app: 'Game.exe', appName: 'Game' })).toMatchObject({
      activeSec: 0,
      state: 'within',
    });
  });

  it('leaves out goals of an archived project, or of a kind it doesn’t know', () => {
    expect(progress({ subject: 'project', projectId: 'archived' })).toBeUndefined();
    expect(progress({ subject: 'category' })).toBeUndefined();
    expect(progress({ devices: 'tablet' })).toBeUndefined();
    expect(progress({ direction: 'between' })).toBeUndefined();
  });
});

describe('Ignore app', () => {
  it('deletes that app’s goals, and no other', async () => {
    const { store } = await openTestStore();
    const context = { store } as WriteContext;
    const app = (name: string, direction: 'at_most' | 'at_least'): ScreenGoalFields => ({
      subject: 'app',
      app: `${name}.exe`,
      appName: name,
      direction,
      minutes: 30,
    });
    await store.write(async (tx) => {
      for (const each of [app('Game', 'at_most'), app('Game', 'at_least'), app('Code', 'at_least')])
        await store.repos.screenGoals.save(tx, each);
    });
    await runWrite(context, 'screen.ignoreApp', { app: 'GAME.EXE', appName: 'Game' });
    const left = await store.repos.screenGoals.list(store.db);
    expect(left.map((each) => each.appName)).toEqual(['Code']);
  });
});
