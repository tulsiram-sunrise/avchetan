import {
  daysBetween,
  type LocalDate,
  type LocalTime,
  localDate,
  localTime,
  type TimeZone,
  type UtcInstant,
} from '@avchetan/shared';

/** A plan counts in minutes from its own day's midnight, by the clock on the wall (ADR-0046). */

export const DAY_MIN = 24 * 60;
/** Starts are on these minutes, so a plan reads 10:05 and not 10:07. */
export const STEP_MIN = 5;

export const roundUp = (minute: number) => Math.ceil(minute / STEP_MIN) * STEP_MIN;

/** `HH:MM` as minutes since midnight. */
export function minuteOfDay(time: LocalTime): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

/** A plan's minute as `HH:MM`; 1470 is 00:30 on the next day. */
export function planTime(minute: number): LocalTime {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(Math.floor(minute / 60) % 24)}:${two(minute % 60)}`;
}

/** Where `now` is in the plan of `planDate`: negative before it, over 1440 on the day after. */
export function planMinute(now: UtcInstant, timeZone: TimeZone, planDate: LocalDate): number {
  const days = daysBetween(planDate, localDate(now, timeZone));
  return days * DAY_MIN + minuteOfDay(localTime(now, timeZone));
}
