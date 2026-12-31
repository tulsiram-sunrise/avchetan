import {
  addDays,
  type LocalDate,
  type RECIPE_DUE_DAYS,
  type RECIPE_SHOW_DAYS,
  type Weekday,
  weekdayOf,
} from '@avchetan/shared';

/** A recipe's relative days, worked out from the local date at each run (teach-avchetan.md §1). */

type DueDay = (typeof RECIPE_DUE_DAYS)[number];
type ShowDay = (typeof RECIPE_SHOW_DAYS)[number];

/** The nearest such weekday after `today` (`step` 1) or before it (-1), never `today` itself. */
function nearest(weekday: Weekday, today: LocalDate, step: 1 | -1): LocalDate {
  let day = addDays(today, step);
  while (weekdayOf(day) !== weekday) day = addDays(day, step);
  return day;
}

export function dueDate(due: DueDay, today: LocalDate): LocalDate {
  if (due === 'today') return today;
  if (due === 'tomorrow') return addDays(today, 1);
  return nearest(due, today, 1);
}

/** The days a `show` step covers, both included; a weekday is the last one gone by. */
export function showRange(when: ShowDay, today: LocalDate): { from: LocalDate; to: LocalDate } {
  if (when === 'last_7_days') return { from: addDays(today, -6), to: today };
  const day =
    when === 'today'
      ? today
      : when === 'yesterday'
        ? addDays(today, -1)
        : when === 'tomorrow'
          ? addDays(today, 1)
          : nearest(when, today, -1);
  return { from: day, to: day };
}

/** `yesterday`, `on Monday`, `in the last 7 days`. */
export function dayWords(when: ShowDay): string {
  if (when === 'today' || when === 'yesterday' || when === 'tomorrow') return when;
  if (when === 'last_7_days') return 'in the last 7 days';
  return `on ${weekdayName(when)}`;
}

export function dueWords(due: DueDay): string {
  return due === 'today' || due === 'tomorrow' ? due : weekdayName(due);
}

const weekdayName = (weekday: Weekday) => weekday.charAt(0).toUpperCase() + weekday.slice(1);
