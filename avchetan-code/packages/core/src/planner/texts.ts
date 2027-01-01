import type { PlanHours } from '@avchetan/db';
import {
  addDays,
  formatLocalDate,
  isValidLocalTime,
  type LocalDate,
  type LocalTime,
} from '@avchetan/shared';
import { describeRoutine } from '../routines/describe';
import { type DraftDay, type DraftItem, hoursBetween, type TypedNote } from './draft';
import { DAY_MIN, planTime } from './minutes';
import type { ScheduleRow } from './schedule-view';

/** The day planner's words and typed fields, the same in both apps. */

export function planNoteText(note: TypedNote): string {
  switch (note.kind) {
    case 'linked':
      return `“${note.title}” is one of your open tasks, so the plan uses that task.`;
    case 'already':
      return `“${note.title}” is already in this plan.`;
    case 'routine':
      return `“${note.title}” is one of your routines, at ${planTime(note.from)} that day, so it isn’t added again.`;
  }
}

/** "Tomorrow, Friday, 2 January" */
export function planDayText(day: LocalDate, today: LocalDate): string {
  const date = formatLocalDate(day, { weekday: 'long', day: 'numeric', month: 'long' });
  if (day === today) return `Today, ${date}`;
  return day === addDays(today, 1) ? `Tomorrow, ${date}` : date;
}

/** Minutes typed by hand; null when left empty or not a length an item can have. */
export function readMinutes(text: string): number | null {
  const minutes = Math.round(Number(text));
  return text.trim() && minutes >= 1 && minutes <= DAY_MIN ? minutes : null;
}

/** A time typed by hand: 9:30, 9.30, 930 or 9; null for anything else. */
export function readTime(text: string): LocalTime | null {
  const [, hours = '', minutes = '00'] = /^(\d{1,2})(?:[:. ]?(\d{2}))?$/.exec(text.trim()) ?? [];
  const time = `${hours.padStart(2, '0')}:${minutes}`;
  return hours && isValidLocalTime(time) ? time : null;
}

/** Where a length nobody gave comes from. */
export function guessText({ length: { lengthSource } }: DraftItem): string | null {
  if (lengthSource === 'given') return null;
  return lengthSource === 'usual' ? '~ your usual' : '~ a guess';
}

export const HOURS_FROM_TEXT: Record<DraftDay['hoursFrom'], string | null> = {
  given: null,
  routines: 'From your routines with Tasks can go here on.',
  default: 'A guess: change it to when you are free.',
};

/** Another stretch to start with: the two hours after the last one, or 09:00 to 17:00. */
export function nextFreeHours(hours: readonly PlanHours[]): PlanHours {
  const last = Math.max(0, ...hours.map(({ to }) => to));
  if (hours.length === 0 || last > 21 * 60) return hoursBetween('09:00', '17:00');
  return { from: last + 60, to: last + 180 };
}

/** What a schedule's line does to the routines you have; null for a new one. */
export function scheduleChangeText({ line: { routine }, state }: ScheduleRow): string | null {
  if (!routine) return null;
  if (state === 'same') return 'You have this already, so nothing changes.';
  const paused = routine.pausedAt === null ? '' : ', paused; saving starts it again';
  return `Changes your routine ${routine.title}. Now: ${describeRoutine(routine)}${paused}`;
}

/** A line's days and time, as it will be saved. */
export const scheduleLineText = ({ line, fields }: ScheduleRow): string =>
  describeRoutine({ id: line.routine?.id ?? '', ...fields });
