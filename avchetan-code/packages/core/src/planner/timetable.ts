import type { PlanHours } from '@avchetan/db';
import type { PlanOnDay } from '@avchetan/db/sqlite';
import { planItemDone } from '@avchetan/db/sqlite';
import type { RoutineHours } from './day-hours';
import { DAY_MIN, planTime } from './minutes';

/** A day plan as a list to read: its items with the day's routines drawn in at their times. */

export type TimetableRow<T> = PlanHours & { current: boolean } & (
    | { kind: 'item'; item: T; overlaps: boolean }
    | { kind: 'routine'; routineId: string; title: string }
  );

type Entry<T> = PlanHours & { item: T; done: boolean };

const meet = (a: PlanHours, b: PlanHours) => a.from < b.to && b.from < a.to;

/**
 * Items and blocking routines by time. Routines before the first thing of the day or after the
 * last are left out, so last night's sleep isn't a row. A done item overlaps nothing: its time is
 * free again. `now` is the minute of the plan's day it is.
 */
export function timetable<T>(
  entries: readonly Entry<T>[],
  blocked: readonly RoutineHours[],
  freeHours: readonly PlanHours[],
  now: number,
): TimetableRow<T>[] {
  const all = [...entries, ...freeHours];
  const span = {
    from: Math.min(...all.map(({ from }) => from)),
    to: Math.max(...all.map(({ to }) => to)),
  };
  const isNow = ({ from, to }: PlanHours) => from <= now && now < to;
  const open = entries.filter(({ done }) => !done);
  const items = entries.map((entry): TimetableRow<T> => {
    const { from, to, item, done } = entry;
    const others = [...open.filter((each) => each !== entry), ...blocked];
    const overlaps = !done && others.some((each) => meet(each, entry));
    return { kind: 'item', item, from, to, overlaps, current: !done && isNow(entry) };
  });
  const routines = blocked
    .filter((each) => meet(each, span))
    .map((each): TimetableRow<T> => ({ kind: 'routine', ...each, current: isNow(each) }));
  return [...items, ...routines].sort((a, b) => a.from - b.from || a.to - b.to);
}

/** A saved plan's rows. */
export function planTimetable(
  { items }: PlanOnDay,
  blocked: readonly RoutineHours[],
  now: number,
): TimetableRow<PlanOnDay['items'][number]>[] {
  const entries = items.map((each) => ({
    from: each.item.startMin,
    to: each.item.startMin + each.item.lengthMin,
    item: each,
    done: planItemDone(each),
  }));
  return timetable(entries, blocked, [], now);
}

/** "10:00–12:00", with "(next day)" for what starts after midnight. */
export const planSpan = ({ from, to }: PlanHours): string =>
  `${planTime(from)}–${planTime(to)}${from >= DAY_MIN ? ' (next day)' : ''}`;
