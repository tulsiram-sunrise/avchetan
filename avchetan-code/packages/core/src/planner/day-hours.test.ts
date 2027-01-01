import type { Routine } from '@avchetan/db/sqlite';
import { starterRoutineId } from '@avchetan/db/sqlite';
import { describe, expect, it } from 'vitest';
import { freeHoursFor, routineHours } from './day-hours';
import { planMinute, planTime } from './minutes';

// A Friday.
const FRIDAY = '2027-01-01';
const routine = (title: string, start: string, end: string, over: Partial<Routine> = {}) =>
  ({
    id: title,
    title,
    kind: 'assumed',
    repeatRule: { freq: 'daily', start: '2026-10-01' },
    windowStart: start,
    windowEnd: end,
    pausedAt: null,
    holdsTasks: null,
    ...over,
  }) as Routine;
const work = routine('Work hours', '09:00', '17:00', {
  id: starterRoutineId('work-hours'),
  repeatRule: {
    freq: 'weekly',
    start: '2026-10-01',
    byWeekday: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
  },
});
const on = (date: string, routines: Routine[], skipped: string[] = []) =>
  routineHours({
    date,
    routines,
    skipped: skipped.map((routineId) => ({ routineId, scheduledDate: date })),
  });
const shown = (hours: { from: number; to: number; title: string }[]) =>
  hours.map(({ from, to, title }) => `${title} ${from}-${to}`);

describe('a day’s routines', () => {
  it('blocks last night’s sleep, tonight’s and nothing that is paused, skipped or timeless', () => {
    const hours = on(
      FRIDAY,
      [
        routine('Sleep', '23:00', '07:00'),
        routine('Lunch', '13:00', '14:00'),
        routine('Paused', '15:00', '16:00', { pausedAt: '2026-12-01T00:00:00.000Z' }),
        routine('Skipped', '16:00', '17:00'),
        { ...routine('Water plants', '', ''), windowStart: null, windowEnd: null },
      ],
      ['Skipped'],
    );
    expect(shown(hours.blocked)).toEqual(['Sleep 0-420', 'Lunch 780-840', 'Sleep 1380-1860']);
  });

  it('gives the hours to plan in: yours, the work hours, or 9 to 5', () => {
    const friday = on(FRIDAY, [work]);
    expect(shown(friday.blocked)).toEqual([]);
    expect(freeHoursFor([], friday)).toEqual({
      hours: [{ from: 540, to: 1020 }],
      source: 'routines',
    });
    expect(freeHoursFor([{ from: 600, to: 660 }], friday)).toEqual({
      hours: [{ from: 600, to: 660 }],
      source: 'given',
    });
    const sunday = on('2027-01-03', [work]);
    expect(freeHoursFor([], sunday)).toEqual({
      hours: [{ from: 540, to: 1020 }],
      source: 'default',
    });
    // Switched off, work hours block like any other routine.
    expect(shown(on(FRIDAY, [{ ...work, holdsTasks: false }]).blocked)).toEqual([
      'Work hours 540-1020',
    ]);
  });
});

describe('the plan’s clock', () => {
  it('follows the wall clock, past midnight too', () => {
    expect(planMinute('2027-01-01T10:00:00.000Z', 'Asia/Kolkata', FRIDAY)).toBe(930);
    expect(planMinute('2027-01-01T19:00:00.000Z', 'Asia/Kolkata', FRIDAY)).toBe(1470);
    expect(planTime(1470)).toBe('00:30');
  });
});
