import type { ScreenGoalFields } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { goalAppsQuery, screenGoalsQuery } from '../queries/screen-goals';
import { runWrite, type WriteContext } from '../writes/actions';
import {
  goalAbout,
  goalFields,
  goalMinutes,
  goalOn,
  goalProgressText,
  goalRuleText,
} from './goal-form';
import type { ScreenGoalProgress, ScreenGoalState } from './goals';

const DAY = '2026-12-28';

const progress = (state: ScreenGoalState, minutes: number, activeSec: number) =>
  ({
    goal: { minutes },
    direction: state === 'within' || state === 'passed' ? 'at_most' : 'at_least',
    activeSec,
    targetSec: minutes * 60,
    state,
  }) as ScreenGoalProgress;

describe('a goal in words', () => {
  it('says how far it is, and in words when it is passed or reached', () => {
    const text = (...args: Parameters<typeof progress>) => goalProgressText(progress(...args));
    expect(text('within', 30, 24 * 60 + 59)).toBe('24 of 30 min');
    expect(text('within', 30, 0)).toBe('0 of 30 min');
    expect(text('under_way', 180, 70 * 60)).toBe('1 h 10 min of 3 h');
    expect(text('passed', 30, 34 * 60)).toBe('34 of 30 min, 4 min over');
    expect(text('passed', 30, 30 * 60 + 20)).toBe('30 of 30 min, under 1 min over');
    expect(text('passed', 30, 90 * 60)).toBe('1 h 30 min of 30 min, 1 h over');
    expect(text('reached', 180, 185 * 60)).toBe('3 h 5 min of 3 h, reached');
  });

  it('says what was set', () => {
    expect(goalRuleText(progress('within', 30, 0))).toBe('At most 30 min a day');
    expect(goalRuleText(progress('reached', 180, 0))).toBe('At least 3 h a day');
  });
});

describe('goalMinutes', () => {
  it('adds hours and minutes, an empty field as none', () => {
    expect([goalMinutes('1', '30'), goalMinutes('', '45'), goalMinutes(' 2 ', '')]).toEqual([
      90, 45, 120,
    ]);
    expect(goalMinutes('24', '0')).toBe(1440);
  });

  it('refuses nothing, more than a day, and what isn’t a whole number', () => {
    for (const [hours, minutes] of [
      ['0', '0'],
      ['', ''],
      ['24', '1'],
      ['1.5', '0'],
      ['-1', '90'],
      ['x', '5'],
    ] as const) {
      expect(goalMinutes(hours, minutes), `${hours}:${minutes}`).toBeNull();
    }
  });
});

const total = { subject: 'total', devices: 'phone', direction: 'at_most', minutes: 60 } as const;

async function setup() {
  const { store } = await openTestStore();
  const context = { store } as WriteContext;
  const goals = () => screenGoalsQuery(store, DAY).queryFn();
  const save = (goal: ScreenGoalFields, replaces?: string) =>
    runWrite(context, 'screen.saveGoal', { goal, ...(replaces ? { replaces } : {}) });
  return { store, context, goals, save };
}

describe('saving goals', () => {
  it('changes the direction in place, keeping the switches', async () => {
    const { goals, save } = await setup();
    const old = await save({ ...total, onCard: false, notify: true });
    await save({ ...total, direction: 'at_least', minutes: 90 }, old.id);
    const all = await goals();
    expect(all.map(({ name, goal }) => [name, goal.direction, goal.minutes])).toEqual([
      ['The phone', 'at_least', 90],
    ]);
    expect(all[0]?.goal).toMatchObject({ onCard: false, onWidget: true, notify: true });
  });

  it('turns one switch without touching the rest', async () => {
    const { goals, save } = await setup();
    await save({ ...total, notify: true });
    const [before] = await goals();
    if (!before) throw new Error('no goal');
    await save({ ...goalFields(before), onCard: false });
    expect((await goals())[0]?.goal).toMatchObject({ onCard: false, notify: true, minutes: 60 });
  });

  it('finds the goal about an app, whatever its case, and removes it', async () => {
    const { context, goals, save } = await setup();
    const app = { subject: 'app', app: 'Figma.exe', appName: 'Figma' } as const;
    const saved = await save({ ...app, direction: 'at_most', minutes: 30 });
    await save(total);
    const found = goalOn(await goals(), { ...app, app: 'FIGMA.EXE' });
    expect(found && goalAbout(found)).toEqual(app);
    expect(goalOn(await goals(), { subject: 'total', devices: 'all' })).toBeUndefined();
    await runWrite(context, 'screen.removeGoal', { id: saved.id });
    expect(goalOn(await goals(), app)).toBeUndefined();
  });
});

describe('goalAppsQuery', () => {
  it('lists the last 30 days’ apps, most used first, and says which are the phone’s', async () => {
    const { store } = await setup();
    const part = (app: string, appName: string, activeSec: number, loggedDate = DAY) => ({
      loggedDate,
      hour: 9,
      app,
      appName,
      projectId: null,
      tagPaths: [],
      activeSec,
      switchCount: 1,
      maxStreakSec: activeSec,
    });
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        part('slack.exe', 'Slack', 600),
        part('com.slack', 'Slack', 900),
        part('slack.exe', 'Slack', 600, '2026-11-29'),
        part('Old.exe', 'Old', 9000, '2026-11-28'),
      ]),
    );
    const apps = await goalAppsQuery(store, DAY).queryFn();
    expect(apps.map(({ label }) => label)).toEqual(['Slack', 'Slack (phone)']);
  });
});
