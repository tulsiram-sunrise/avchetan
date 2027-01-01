import type { PlanHours } from '@avchetan/db';
import { type Routine, routineHoldsTasks, routineRule } from '@avchetan/db/sqlite';
import type { RepeatRule } from '@avchetan/shared';
import { joinHours } from './day-hours';
import { DAY_MIN, planTime } from './minutes';
import { type PlaceItem, placeDay } from './place';
import {
  type ScheduleDraft,
  type ScheduleFields,
  type ScheduleLine,
  type ScheduleSource,
  weekdaysOf,
  windowOf,
} from './schedule';

/** Finds times for a schedule's lines, and says what saving it changes. Plain code, no AI. */

/** When you are taken to be awake, when no routine says when you sleep. */
const AWAKE: PlanHours = { from: 7 * 60, to: 22 * 60 };

export type ScheduleRow = {
  line: ScheduleLine;
  /** As it will be saved. */
  fields: ScheduleFields;
  state: 'new' | 'change' | 'same';
  /** No free time was long enough, so it has no time of day. */
  noRoom: boolean;
  /** What else is at its time. */
  overlaps: string[];
};

/** A window's parts on one day's clock: a night is its evening and its morning. */
function onClock({ from, to }: PlanHours): PlanHours[] {
  if (to <= DAY_MIN) return [{ from, to }];
  return [
    { from: 0, to: to - DAY_MIN },
    { from, to: DAY_MIN },
  ];
}

const meet = (a: PlanHours, b: PlanHours) =>
  onClock(a).some((one) => onClock(b).some((two) => one.from < two.to && two.from < one.to));

const setTime = ({ time }: ScheduleLine) => (time === 'find' ? null : time);

/** The routines a saved schedule leaves as they are. */
function untouched({ lines }: ScheduleDraft, { routines }: ScheduleSource): Routine[] {
  const changed = new Set(lines.flatMap(({ routine, ticked }) => (ticked && routine?.id) || []));
  return routines.filter(({ id, pausedAt }) => pausedAt === null && !changed.has(id));
}

type Taken = PlanHours & {
  key: string;
  title: string;
  holds: boolean;
  /** It fills its window, unlike a chore that may be done at any time in it. */
  fills: boolean;
  rule: RepeatRule | null;
};

function takenTimes(draft: ScheduleDraft, source: ScheduleSource): Taken[] {
  const kept = untouched(draft, source).flatMap((routine): Taken[] => {
    const hours = windowOf(routine);
    const holds = routineHoldsTasks(routine);
    const fills = !holds || routine.kind === 'assumed';
    const { id: key, title } = routine;
    return hours ? [{ ...hours, key, title, holds, fills, rule: routineRule(routine) }] : [];
  });
  const lines = draft.lines.flatMap((line): Taken[] => {
    const hours = setTime(line);
    const { key, title, holdsTasks: holds, repeatRule: rule } = line;
    return hours ? [{ ...hours, key, title, holds, fills: true, rule }] : [];
  });
  return [...kept, ...lines];
}

/** From the end of the night to its start. */
function awakeHours(taken: readonly Taken[]): PlanHours {
  const night = taken.find(({ to, holds }) => to > DAY_MIN && !holds);
  return night ? { from: night.to - DAY_MIN, to: night.from } : AWAKE;
}

/**
 * Starts for the lines that have no time, as if all of it happened on one day. Meals are first:
 * they may go inside work hours, where nothing else does.
 */
function findTimes(draft: ScheduleDraft, source: ScheduleSource): Map<string, PlanHours> {
  const taken = takenTimes(draft, source).filter(({ fills }) => fills);
  const awake = [awakeHours(taken)];
  const given = draft.freeHours.length > 0 ? joinHours(draft.freeHours) : awake;
  const found = new Map<string, PlanHours>();
  const place = (rest: boolean, freeHours: PlanHours[], blocked: PlanHours[]) => {
    const lines = draft.lines.filter((line) => line.time === 'find' && line.rest === rest);
    const items = lines.map(
      (line): PlaceItem => ({
        key: line.key,
        lengthMin: line.lengthMin,
        fixedStart: null,
        part: line.part,
        due: false,
        offered: false,
      }),
    );
    const day = { freeHours, blocked, earliest: 0, breakMin: source.breakMin };
    for (const { key, startMin } of placeDay(day, items).placed) {
      const length = items.find((item) => item.key === key)?.lengthMin ?? 0;
      found.set(key, { from: startMin, to: startMin + length });
    }
  };
  place(true, awake, taken.filter(({ holds }) => !holds).flatMap(onClock));
  place(false, given, [...taken, ...found.values()].flatMap(onClock));
  return found;
}

/** Whether two rules fall on a day together; one that isn't by weekday is taken not to. */
function shareDay(a: RepeatRule | null, b: RepeatRule | null): boolean {
  const [one, two] = [a && weekdaysOf(a), b && weekdaysOf(b)];
  if (!one || !two) return false;
  return one === 'all' || two === 'all' || one.some((day) => two.includes(day));
}

function stateOf({ routine, repeatRule, kind, title }: ScheduleLine, fields: ScheduleFields) {
  if (!routine) return 'new';
  const same =
    routine.pausedAt === null &&
    routine.title === title &&
    routine.kind === kind &&
    (routine.windowStart ?? null) === fields.windowStart &&
    (routine.windowEnd ?? null) === fields.windowEnd &&
    routineHoldsTasks(routine) === fields.holdsTasks &&
    JSON.stringify(routineRule(routine)) === JSON.stringify(repeatRule);
  return same ? 'same' : 'change';
}

/** Each line with its time, what it changes and what is in its way. */
export function viewSchedule(draft: ScheduleDraft, source: ScheduleSource): ScheduleRow[] {
  const found = findTimes(draft, source);
  const timeOf = (line: ScheduleLine) => setTime(line) ?? found.get(line.key) ?? null;
  const placed = {
    ...draft,
    lines: draft.lines
      .filter(({ ticked }) => ticked)
      .map((line) => ({ ...line, time: timeOf(line) })),
  };
  // Lunch inside work hours is as it should be, so only what fills its time is in the way.
  const filling = takenTimes(placed, source).filter(({ holds }) => !holds);
  return draft.lines.map((line) => {
    const time = timeOf(line);
    const fields: ScheduleFields = {
      title: line.title,
      kind: line.kind,
      repeatRule: line.repeatRule,
      windowStart: time && planTime(time.from),
      windowEnd: time && planTime(time.to),
      holdsTasks: line.holdsTasks,
    };
    const inTheWay = filling.filter(
      (each) =>
        each.key !== line.key && time && meet(each, time) && shareDay(each.rule, line.repeatRule),
    );
    return {
      line,
      fields,
      state: stateOf(line, fields),
      noRoom: line.time === 'find' && time === null,
      overlaps: line.ticked && !line.holdsTasks ? inTheWay.map(({ title }) => title) : [],
    };
  });
}

/** What `routine.saveSchedule` takes; null when nothing ticked is new or changed. */
export function scheduleToSave(rows: readonly ScheduleRow[]) {
  const lines = rows
    .filter(({ line, state }) => line.ticked && state !== 'same')
    .map(({ line, fields }) => ({ id: line.routine?.id ?? null, ...fields }));
  return lines.length > 0 ? lines : null;
}
