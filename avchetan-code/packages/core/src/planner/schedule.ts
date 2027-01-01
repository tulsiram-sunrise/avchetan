import type { DayPart, PlanHours } from '@avchetan/db';
import {
  type Routine,
  routineHoldsTasks,
  routineRule,
  starterRoutineId,
} from '@avchetan/db/sqlite';
import type { LocalDate, LocalTime, RepeatRule, Weekday } from '@avchetan/shared';
import { type LengthSample, lengthFor } from './lengths';
import { DAY_MIN, minuteOfDay } from './minutes';
import { givenLength, type PlanRequest, type RequestItem } from './request';

/**
 * A regular schedule being made from what was typed (docs/product/day-planner.md#3-a-regular-schedule):
 * one line for each routine to add or change. schedule-view.ts finds times for those without one.
 */

/** What the device knows about the routines; read by `scheduleSourceQuery`. */
export type ScheduleSource = {
  today: LocalDate;
  routines: Routine[];
  samples: LengthSample[];
  breakMin: number;
};

/** A routine as the form edits it and as it is saved. */
export type ScheduleFields = {
  title: string;
  kind: 'assumed' | 'confirm';
  repeatRule: RepeatRule;
  windowStart: LocalTime | null;
  windowEnd: LocalTime | null;
  holdsTasks: boolean;
};

export type ScheduleLine = Omit<ScheduleFields, 'windowStart' | 'windowEnd'> & {
  key: string;
  /** The routine it changes; null for a new one. */
  routine: Routine | null;
  /** Its time: one that was said or is kept, one still to be found, or none. */
  time: PlanHours | 'find' | null;
  lengthMin: number;
  part: DayPart | null;
  /** A meal or a rest may go inside work hours. */
  rest: boolean;
  ticked: boolean;
};

export type ScheduleDraft = { lines: ScheduleLine[]; freeHours: PlanHours[] };

const NOON = 12 * 60;
/** The shortest night or working day a guess is believed for; 8 hours is used instead. */
const SHORT_HOURS = 3 * 60;
const USUAL_HOURS = 8 * 60;
/** When work and the night start when nobody said, as the starters do. */
const USUAL_START = { work: 9 * 60, sleep: 23 * 60, none: null };
const WORKDAYS: readonly Weekday[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/** Meals have their time of day, also when nobody says it. */
const MEALS: readonly [RegExp, DayPart][] = [
  [/\bbreakfast\b/i, 'morning'],
  [/\blunch\b/i, 'afternoon'],
  [/\b(?:dinner|supper)\b/i, 'evening'],
];

const plain = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/** A routine's own window as minutes from its day's midnight; null without one. */
export function windowOf(routine: Pick<Routine, 'windowStart' | 'windowEnd'>): PlanHours | null {
  const { windowStart, windowEnd } = routine;
  if (!windowStart || !windowEnd || windowStart === windowEnd) return null;
  const from = minuteOfDay(windowStart);
  const to = minuteOfDay(windowEnd);
  return { from, to: to > from ? to : to + DAY_MIN };
}

/** The routine a line changes: the one of that title, else *Work hours* or *Sleep* for those. */
function routineFor(item: RequestItem, routines: readonly Routine[], taken: ReadonlySet<string>) {
  const free = routines.filter((each) => !taken.has(each.id) && routineRule(each) !== null);
  const starter =
    item.hours === 'none' ? null : starterRoutineId(item.hours === 'work' ? 'work-hours' : 'sleep');
  return (
    free.find((each) => plain(each.title) === plain(item.title)) ??
    free.find((each) => each.id === starter) ??
    null
  );
}

/** "Sleep by 11" that came back as 11:00 is the night's 23:00. */
function startOf(item: RequestItem): number | null {
  if (!item.at) return null;
  const at = minuteOfDay(item.at);
  const end = item.until ? minuteOfDay(item.until) : null;
  const meantNight =
    item.hours === 'sleep' && at >= 7 * 60 && at <= NOON + 59 && (end === null || end <= at);
  return meantNight ? (at + NOON) % DAY_MIN : at;
}

function lengthOf(item: RequestItem, kept: PlanHours | null, samples: readonly LengthSample[]) {
  const start = startOf(item);
  if (item.hours === 'sleep' && start !== null && item.until && item.minutes === 0) {
    return (minuteOfDay(item.until) - start + DAY_MIN) % DAY_MIN;
  }
  const given = givenLength(item);
  if (given !== null) return given;
  if (kept) return kept.to - kept.from;
  const aiGuess = Math.round(item.guess) || null;
  if (item.hours === 'none')
    return lengthFor({ title: item.title, given, aiGuess }, samples).lengthMin;
  return aiGuess === null || aiGuess < SHORT_HOURS ? USUAL_HOURS : aiGuess;
}

function timeOf(item: RequestItem, kept: PlanHours | null, length: number): ScheduleLine['time'] {
  const said = startOf(item);
  const before = item.until ? minuteOfDay(item.until) - length + DAY_MIN : null;
  // With no time said, a routine that has one keeps it.
  const unsaid = item.part === 'none' ? (kept?.from ?? null) : null;
  const start = said ?? before ?? unsaid ?? USUAL_START[item.hours];
  if (start === null) return 'find';
  return { from: start % DAY_MIN, to: (start % DAY_MIN) + length };
}

const everyWeek = (weekdays: readonly Weekday[], start: LocalDate): RepeatRule =>
  weekdays.length === 7
    ? { freq: 'daily', start }
    : { freq: 'weekly', start, byWeekday: [...weekdays] };

/** The days a plain weekly or daily rule falls on; null for any other rule. */
export function weekdaysOf(rule: RepeatRule): readonly Weekday[] | 'all' | null {
  if ((rule.interval ?? 1) !== 1 || rule.until || rule.count !== undefined) return null;
  if (rule.freq === 'daily') return 'all';
  if (rule.freq !== 'weekly' || !rule.byWeekday) return null;
  return rule.byWeekday.length === 7 ? 'all' : rule.byWeekday;
}

function sameDays(a: RepeatRule, b: RepeatRule): boolean {
  const [one, two] = [weekdaysOf(a), weekdaysOf(b)];
  if (!one || !two || one === 'all' || two === 'all') return one !== null && one === two;
  return one.length === two.length && one.every((day) => two.includes(day));
}

/** The days said, else the routine's own, else every day, or Monday to Friday for work. */
function ruleFor(item: RequestItem, routine: Routine | null, today: LocalDate): RepeatRule {
  const current = routine ? routineRule(routine) : null;
  if (item.weekdays.length === 0 && current) return current;
  const unsaid = item.hours === 'work' ? WORKDAYS : [];
  const weekdays = item.weekdays.length > 0 ? item.weekdays : unsaid;
  const rule: RepeatRule =
    weekdays.length === 0 ? { freq: 'daily', start: today } : everyWeek(weekdays, today);
  // On the same days, the rule stays as it is, with the day it began.
  return current && sameDays(current, rule) ? current : rule;
}

function toLine(
  item: RequestItem,
  key: string,
  routine: Routine | null,
  source: ScheduleSource,
): ScheduleLine {
  const kept = routine ? windowOf(routine) : null;
  // A whole day would start and end at the same time.
  const lengthMin = Math.min(DAY_MIN - 5, Math.max(5, lengthOf(item, kept, source.samples)));
  const meal = item.kind === 'break' ? MEALS.find(([word]) => word.test(item.title))?.[1] : null;
  return {
    key,
    routine,
    title: routine?.title ?? item.title,
    kind: (routine?.kind ??
      (item.hours === 'none' ? 'confirm' : 'assumed')) as ScheduleLine['kind'],
    repeatRule: ruleFor(item, routine, source.today),
    holdsTasks: routine ? routineHoldsTasks(routine) : item.hours === 'work',
    time: timeOf(item, kept, lengthMin),
    lengthMin,
    part: item.part === 'none' ? (meal ?? null) : item.part,
    rest: item.kind === 'break',
    ticked: true,
  };
}

/** The lines for what was read. Each routine is changed by one line at most. */
export function startSchedule(
  { items, freeHours }: Pick<PlanRequest, 'items' | 'freeHours'>,
  source: ScheduleSource,
): ScheduleDraft {
  const taken = new Set<string>();
  const lines = items.map((item, index) => {
    const routine = routineFor(item, source.routines, taken);
    if (routine) taken.add(routine.id);
    return toLine(item, `line-${index}`, routine, source);
  });
  return { lines, freeHours };
}

const change = (draft: ScheduleDraft, key: string, next: Partial<ScheduleLine>): ScheduleDraft => ({
  ...draft,
  lines: draft.lines.map((line) => (line.key === key ? { ...line, ...next } : line)),
});

export const tickLine = (draft: ScheduleDraft, key: string, ticked: boolean): ScheduleDraft =>
  change(draft, key, { ticked });

/** A line as the form left it. A time that wasn't touched can still move when others change. */
export function editLine(
  draft: ScheduleDraft,
  key: string,
  shown: Pick<ScheduleFields, 'windowStart' | 'windowEnd'>,
  { windowStart, windowEnd, ...fields }: ScheduleFields,
): ScheduleDraft {
  const touched = windowStart !== shown.windowStart || windowEnd !== shown.windowEnd;
  const time = windowOf({ windowStart, windowEnd });
  return change(draft, key, {
    ...fields,
    ...(touched ? { time, lengthMin: time ? time.to - time.from : 0 } : {}),
  });
}
