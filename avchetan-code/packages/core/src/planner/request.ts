import type { PlanHours } from '@avchetan/db';
import {
  addDays,
  type LocalDate,
  type LocalTime,
  type PlanReply,
  type PlanReplyItem,
  REPEAT_WEEKDAYS,
  type Weekday,
  weekdayOf,
} from '@avchetan/shared';
import {
  addTyped,
  hoursBetween,
  type PlanDraft,
  type PlanSource,
  type TypedItem,
  type TypedNote,
  timeInPlan,
} from './draft';
import { minuteOfDay, planTime } from './minutes';

/** What the AI read, made into changes to a draft plan; day names become dates here, in code. */

/** A plan covers one to three days. */
export const MAX_PLAN_DAYS = 3;
const MAX_TITLE = 200;
const NOON = 12 * 60;

export type RequestItem = PlanReplyItem & { date: LocalDate | null };

export type PlanRequest = {
  /** What the words ask for; the page offers the other kind too. */
  kind: 'day_plan' | 'schedule';
  /** The days named, in order; empty when none was. */
  dates: LocalDate[];
  freeHours: PlanHours[];
  items: RequestItem[];
  /** What the person should know about the reading. */
  notes: string[];
};

/** A weekday is the next one, today included. */
function dateOf(day: string, today: LocalDate): LocalDate {
  if (day === 'today') return today;
  if (day === 'tomorrow') return addDays(today, 1);
  const week = [0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(today, offset));
  return week.find((date) => weekdayOf(date) === day) ?? day;
}

const isWeekday = (day: string): day is Weekday => REPEAT_WEEKDAYS.some((each) => each === day);

/** The days a thing repeats on, when it is for a schedule: its own, else those of everything. */
function repeatsOn(item: PlanReplyItem, days: readonly string[]): Weekday[] {
  const own = [...item.weekdays, item.day].filter(isWeekday);
  const named = new Set(own.length > 0 ? own : days.filter(isWeekday));
  return REPEAT_WEEKDAYS.filter((day) => named.has(day));
}

/** "10 to 6" that came back as 10:00 to 06:00 means the evening: nobody is free all night. */
export function dayHoursBetween(from: LocalTime, to: LocalTime): PlanHours {
  const start = minuteOfDay(from);
  const end = minuteOfDay(to);
  const meantEvening = end <= start && start < NOON && end + NOON > start;
  return hoursBetween(from, meantEvening ? planTime(end + NOON) : to);
}

/** The days a plan is for, and what to say about those that were left out. */
function planDates(reply: PlanReply, today: LocalDate): Pick<PlanRequest, 'dates' | 'notes'> {
  const notes: string[] = [];
  const named = [...reply.days, ...reply.items.map(({ day }) => day).filter(Boolean)];
  const all = [...new Set(named.map((day) => dateOf(day, today)))].sort();
  const coming = all.filter((date) => date >= today);
  const dates = coming.slice(0, MAX_PLAN_DAYS);
  if (coming.length < all.length) notes.push('A day that has passed can’t be planned.');
  if (dates.length < coming.length) {
    notes.push(`A plan covers up to ${MAX_PLAN_DAYS} days, so this is for the first ones.`);
  }
  return { dates, notes };
}

export function planRequest(reply: PlanReply, today: LocalDate): PlanRequest {
  const repeats = reply.kind === 'schedule' && reply.items.length > 0;
  // A schedule's days say when it repeats, not which days to plan.
  const { dates, notes } = repeats ? { dates: [], notes: [] } : planDates(reply, today);
  return {
    kind: repeats ? 'schedule' : 'day_plan',
    dates,
    freeHours: reply.free.map(({ from, to }) => dayHoursBetween(from, to)),
    items: reply.items.map((item) => {
      const date = item.day ? dateOf(item.day, today) : null;
      const weekdays = repeatsOn(item, reply.days);
      return { ...item, weekdays, date: date && dates.includes(date) ? date : null };
    }),
    notes,
  };
}

/** The length typed, also as "3 to 4"; null when neither was. */
export function givenLength({ minutes, at, until }: RequestItem): number | null {
  if (minutes > 0) return Math.round(minutes);
  if (!at || !until) return null;
  const { from, to } = dayHoursBetween(at, until);
  return to - from;
}

/** A read item as something typed, on its day when the plan has several. */
function toTyped(item: RequestItem, { days }: PlanDraft): TypedItem {
  const named = days.findIndex(({ date }) => date === item.date);
  const any = days.length === 1 ? 0 : null;
  const day = named === -1 ? any : named;
  return {
    title: item.title.slice(0, MAX_TITLE),
    lengthMin: givenLength(item),
    aiGuess: Math.round(item.guess) || null,
    startMin: item.at ? timeInPlan(item.at, days[day ?? 0]?.freeHours ?? []) : null,
    part: item.part === 'none' ? null : item.part,
    kind: item.kind,
    day,
  };
}

/** Puts what was read into a draft that is already for its days. */
export function applyPlanRequest(
  draft: PlanDraft,
  source: PlanSource,
  { freeHours, items }: PlanRequest,
): { draft: PlanDraft; notes: TypedNote[] } {
  const hours = { freeHours, hoursFrom: 'given' as const };
  const free = freeHours.length > 0;
  let next = free ? { ...draft, days: draft.days.map((day) => ({ ...day, ...hours })) } : draft;
  const notes: TypedNote[] = [];
  for (const item of items) {
    const added = addTyped(next, source, toTyped(item, next));
    next = added.draft;
    if (added.note) notes.push(added.note);
  }
  return { draft: next, notes };
}
