import { type DayScreenTime, type ScreenGoalProgress, summarizeScreenDay } from '@avchetan/core';
import type { ScreenBucket } from '@avchetan/db/sqlite';
import { describe, expect, it } from 'vitest';
import { screenWidget } from './screen-widget';

const DAY = '2026-10-26';
const bucket = (app: string, appName: string, hour: number, minutes: number) =>
  ({
    loggedDate: DAY,
    hour,
    app,
    appName,
    activeSec: minutes * 60,
    projectId: null,
    contextName: null,
  }) as unknown as ScreenBucket;

const day = (...buckets: ScreenBucket[]): DayScreenTime =>
  summarizeScreenDay(DAY, buckets, [], new Set());

const busy = day(
  bucket('Code.exe', 'Visual Studio Code', 9, 45),
  bucket('com.example.maps', 'Maps', 9, 15),
  bucket('com.example.maps', 'Maps', 18, 30),
);
const input = { day: DAY, zone: 'Asia/Kolkata', data: busy, icons: {}, goals: [] };

describe('what the Screen time widget keeps', () => {
  it('has the total, each device’s part, the hours and the top apps', () => {
    const shown = screenWidget({
      ...input,
      show: 'apps',
      icons: { 'code.exe': 'data:image/png;base64,abc' },
    });
    expect(shown).toMatchObject({
      show: 'apps',
      day: DAY,
      zone: 'Asia/Kolkata',
      total: '1 h 30 min',
      split: 'PC 45 min · Phone 45 min',
      apps: [
        { name: 'Visual Studio Code', time: '45 min', png: 'abc' },
        { name: 'Maps', time: '45 min', png: null, letter: 'M' },
      ],
    });
    const hours = 'hours' in shown ? shown.hours : [];
    expect(hours).toHaveLength(24);
    expect([hours[9], hours[18], hours[0]]).toEqual([
      [0.75, 0.25],
      [0, 0.5],
      [0, 0],
    ]);
  });

  it('keeps nothing it must not show while the app lock is on', () => {
    expect(screenWidget({ ...input, show: 'hide' })).toEqual({
      show: 'hide',
      day: DAY,
      zone: 'Asia/Kolkata',
    });
    const total = screenWidget({ ...input, show: 'total' });
    expect(total).toMatchObject({ show: 'total', total: '1 h 30 min' });
    expect(JSON.stringify(total)).not.toMatch(/Maps|Code/);
  });

  it('has no total before the first minute', () => {
    expect(screenWidget({ ...input, show: 'apps', data: day() })).toMatchObject({ total: null });
  });
});

describe('goals on the Screen time widget', () => {
  const goal = (name: string, over: Record<string, unknown> = {}) => {
    const { subject = 'app', onWidget = true, minutes = 30, ...rest } = over;
    return {
      goal: { subject, onWidget, minutes },
      name,
      devices: 'all',
      direction: 'at_most',
      activeSec: 24 * 60,
      targetSec: 30 * 60,
      state: 'within',
      ...rest,
    } as unknown as ScreenGoalProgress;
  };
  const maps = goal('Maps', { activeSec: 34 * 60, state: 'passed' });
  const phone = goal('The phone', { subject: 'total', devices: 'phone' });
  const all = goal('All screens', { subject: 'total', minutes: 60, activeSec: 90 * 60 });
  const shown = (show: 'hide' | 'total' | 'apps', ...goals: ScreenGoalProgress[]) =>
    screenWidget({ ...input, show, goals });

  it('hands over the first two that are on, and the one for all screens alone', () => {
    const off = goal('Code', { onWidget: false });
    expect(shown('apps', off, maps, phone, all)).toMatchObject({
      goals: [
        { name: '! Maps', time: '34 of 30 min', said: 'Goal, Maps: 34 of 30 min, 4 min over' },
        { name: 'The phone', time: '24 of 30 min' },
      ],
      totalGoal: { time: '1 h 30 min of 1 h' },
    });
  });

  it('says whose total it is in the small forms, and has none without a total goal', () => {
    expect(shown('apps', phone)).toMatchObject({ totalGoal: { time: 'Phone 24 of 30 min' } });
    expect(shown('apps', maps)).toMatchObject({ totalGoal: null });
  });

  it('names no app or project while the app lock shows the total only, and nothing when hidden', () => {
    const total = shown('total', maps, all);
    expect(total).toMatchObject({ goals: [{ name: 'All screens' }] });
    expect(JSON.stringify(total)).not.toContain('Maps');
    expect(shown('hide', maps, all)).toEqual({ show: 'hide', day: DAY, zone: 'Asia/Kolkata' });
  });
});
