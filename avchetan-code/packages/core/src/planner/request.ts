import type { PlanHours } from '@avchetan/db';
import {
  addDays,
  type LocalDate,
  type LocalTime,
  type PlanReply,
  type PlanReplyItem,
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

export type PlanRequest = {
  /** The days named, in order; empty when none was. */
  dates: LocalDate[];
  freeHours: PlanHours[];
  items: (PlanReplyItem & { date: LocalDate | null })[];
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

/** "10 to 6" that came back as 10:00 to 06:00 means the evening: nobody is free all night. */
function freeBetween(from: LocalTime, to: LocalTime): PlanHours {
  const start = minuteOfDay(from);
  const end = minuteOfDay(to);
  const meantEvening = end <= start && start < NOON && end + NOON > start;
  return hoursBetween(from, meantEvening ? planTime(end + NOON) : to);
}

export function planRequest(reply: PlanReply, today: LocalDate): PlanRequest {
  const notes: string[] = [];
  const named = [...reply.days, ...reply.items.map(({ day }) => day).filter(Boolean)];
  const all = [...new Set(named.map((day) => dateOf(day, today)))].sort();
  const coming = all.filter((date) => date >= today);
  const dates = coming.slice(0, MAX_PLAN_DAYS);
  if (coming.length < all.length) notes.push('A day that has passed can’t be planned.');
  if (dates.length < coming.length) {
    notes.push(`A plan covers up to ${MAX_PLAN_DAYS} days, so this is for the first ones.`);
  }
  if (reply.kind === 'schedule') {
    notes.push(
      'This is a plan for the day shown only. For something that repeats, add it on the Routines page.',
    );
  }
  return {
    dates,
    freeHours: reply.free.map(({ from, to }) => freeBetween(from, to)),
    items: reply.items.map((item) => {
      const date = item.day ? dateOf(item.day, today) : null;
      return { ...item, date: date && dates.includes(date) ? date : null };
    }),
    notes,
  };
}

/** A read item as something typed, on its day when the plan has several. */
function toTyped(item: PlanRequest['items'][number], { days }: PlanDraft): TypedItem {
  const named = days.findIndex(({ date }) => date === item.date);
  const any = days.length === 1 ? 0 : null;
  const day = named === -1 ? any : named;
  return {
    title: item.title.slice(0, MAX_TITLE),
    lengthMin: Math.round(item.minutes) || null,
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
