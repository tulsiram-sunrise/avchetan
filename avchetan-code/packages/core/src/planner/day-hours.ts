import { MAX_PLAN_MIN, type PlanHours } from '@avchetan/db';
import { type Routine, routineHoldsTasks, routineRule } from '@avchetan/db/sqlite';
import { addDays, isOccurrence, type LocalDate } from '@avchetan/shared';
import { DAY_MIN, minuteOfDay } from './minutes';

/** What a day's routines and your words leave to plan in (docs/product/day-planner.md#free-hours). */

/** Used when you gave no hours and no routine has *Tasks can go here* on. */
export const DEFAULT_FREE_HOURS: PlanHours = { from: 9 * 60, to: 17 * 60 };

/** A routine's window on the plan's clock. */
export type RoutineHours = PlanHours & { routineId: string; title: string };

export type DayHours = {
  /** Routines nothing may be placed in: sleep, lunch. */
  blocked: RoutineHours[];
  /** Routines with *Tasks can go here* on: work hours. */
  holding: RoutineHours[];
};

export type FreeHours = { hours: PlanHours[]; source: 'given' | 'routines' | 'default' };

/** Hours in order, those that touch or overlap joined. */
export function joinHours(hours: readonly PlanHours[]): PlanHours[] {
  const joined: PlanHours[] = [];
  for (const { from, to } of [...hours].sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else joined.push({ from, to });
  }
  return joined;
}

/** The window of a routine that starts `offset` days from the plan's, cut to the plan's length. */
function windowOn(routine: Routine, offset: number): PlanHours | null {
  const { windowStart, windowEnd } = routine;
  if (!windowStart || !windowEnd || windowStart === windowEnd) return null;
  const start = minuteOfDay(windowStart);
  const end = minuteOfDay(windowEnd);
  const from = Math.max(0, start + offset * DAY_MIN);
  const to = Math.min(MAX_PLAN_MIN, end + (end < start ? DAY_MIN : 0) + offset * DAY_MIN);
  return from < to ? { from, to } : null;
}

/** A routine's windows around `date`: one that started the day before, its own and the next. */
function windowsAround(
  routine: Routine,
  date: LocalDate,
  skipped: ReadonlySet<string>,
): RoutineHours[] {
  const rule = routineRule(routine);
  if (!rule || routine.pausedAt !== null) return [];
  return [-1, 0, 1].flatMap((offset) => {
    const day = addDays(date, offset);
    if (!isOccurrence(rule, day) || skipped.has(`${routine.id} ${day}`)) return [];
    const window = windowOn(routine, offset);
    return window ? [{ ...window, routineId: routine.id, title: routine.title }] : [];
  });
}

/**
 * The windows of the routines that fall on `date`. Last night's sleep and tomorrow morning count
 * too, since a plan can start early and run past midnight. A paused routine, or one skipped on
 * its day, takes no time.
 */
export function routineHours(input: {
  date: LocalDate;
  routines: readonly Routine[];
  skipped: readonly { routineId: string; scheduledDate: LocalDate }[];
}): DayHours {
  const skipped = new Set(input.skipped.map((day) => `${day.routineId} ${day.scheduledDate}`));
  const windows = (holds: boolean) =>
    input.routines
      .filter((routine) => routineHoldsTasks(routine) === holds)
      .flatMap((routine) => windowsAround(routine, input.date, skipped))
      .sort((a, b) => a.from - b.from || a.to - b.to);
  return { blocked: windows(false), holding: windows(true) };
}

/** The hours to plan in: yours, else the routines that hold tasks, else 09:00 to 17:00. */
export function freeHoursFor(given: readonly PlanHours[], { holding }: DayHours): FreeHours {
  if (given.length > 0) return { hours: joinHours(given), source: 'given' };
  // Only the day's own windows: tomorrow's work hours aren't time for today.
  const today = holding.filter(({ from }) => from < DAY_MIN);
  if (today.length > 0) return { hours: joinHours(today), source: 'routines' };
  return { hours: [{ ...DEFAULT_FREE_HOURS }], source: 'default' };
}
