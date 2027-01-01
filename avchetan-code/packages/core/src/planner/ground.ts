import {
  type LocalDate,
  type LocalTime,
  type PlanReply,
  type PlanReplyItem,
  weekdayOf,
} from '@avchetan/shared';
import { minuteOfDay } from './minutes';

/**
 * Checks what the AI read against the words that were typed. Small models fill in a start time
 * or "today" that nobody said, and put a typed length where their guess goes. What is dropped
 * here is only a detail: the item stays, and the preview shows it for the person to change.
 */

const HOURS = [
  ['twelve', 'noon', 'midday', 'midnight'],
  ['one'],
  ['two'],
  ['three'],
  ['four'],
  ['five'],
  ['six'],
  ['seven'],
  ['eight'],
  ['nine'],
  ['ten'],
  ['eleven'],
];

/** The hour stands in the text, as 20, 8 or eight. */
function saysHour(time: LocalTime, text: string): boolean {
  const hour = Math.floor(minuteOfDay(time) / 60);
  const numbers = new Set((text.match(/\d+/g) ?? []).map(Number));
  const words = new Set(text.match(/\p{L}+/gu) ?? []);
  const onClock = hour % 12;
  // "0830" and "830" hold the hour in one number with the minutes.
  const joined = [...numbers].some((each) => Math.floor(each / 100) === (hour || 12) && each > 99);
  return (
    joined ||
    [hour, onClock, onClock || 12].some((each) => numbers.has(each)) ||
    (HOURS[onClock] ?? []).some((word) => words.has(word))
  );
}

/** The lengths typed, in minutes: "2h", "1.5 hours", "1 h 30", "45 min", "half an hour". */
function typedLengths(text: string): Set<number> {
  const lengths = new Set<number>();
  const number = (digits: string) => Number(digits.replace(',', '.'));
  for (const [, hours = '', rest] of text.matchAll(
    /(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|hours?)\b(?:\s*(?:and\s*)?(\d{1,2})\b)?/g,
  )) {
    lengths.add(Math.round(number(hours) * 60));
    if (rest) lengths.add(Math.round(number(hours) * 60) + Number(rest));
  }
  for (const [, hours, minutes] of text.matchAll(/(\d+)h(\d{1,2})\b/g)) {
    lengths.add(Number(hours) * 60 + Number(minutes));
  }
  for (const [, minutes] of text.matchAll(/(\d+)[\s-]*(?:m|mins?|minutes?)\b/g)) {
    lengths.add(Number(minutes));
  }
  if (/\bhalf (?:an )?hour\b/.test(text)) lengths.add(30);
  if (/\b(?:an|one) hour\b/.test(text)) lengths.add(60);
  return lengths;
}

/** A guess that is a length you typed is that length, when no other item has taken it. */
function groundItem(
  item: PlanReplyItem,
  text: string,
  today: LocalDate,
  free: Set<number>,
): PlanReplyItem {
  const typed = item.minutes === 0 && free.has(item.guess);
  if (typed) free.delete(item.guess);
  return {
    ...item,
    minutes: typed ? item.guess : item.minutes,
    at: item.at && saysHour(item.at, text) ? item.at : '',
    day: isMadeUpToday(item.day, text, today) ? '' : item.day,
  };
}

/**
 * Today, named in any way, when nobody did: the prompt says which day it is, and a small model
 * repeats it. Without it the plan stays on the day the page shows.
 */
function isMadeUpToday(day: string, text: string, today: LocalDate): boolean {
  const weekday = weekdayOf(today);
  if (day !== 'today' && day !== weekday && day !== today) return false;
  const date = String(Number(today.slice(-2)));
  const said = text.includes(weekday) || new RegExp(`\\b0?${date}(?:st|nd|rd|th)?\\b`).test(text);
  return !said && !SAYS_TODAY.test(text);
}

const SAYS_TODAY = /\b(?:today|tonight|now|this (?:morning|afternoon|evening))\b/;

export function groundReply(reply: PlanReply, words: string, today: LocalDate): PlanReply {
  const text = words.toLowerCase();
  const lengths = typedLengths(text);
  for (const { minutes } of reply.items) lengths.delete(minutes);
  return {
    ...reply,
    days: reply.days.filter((day) => !isMadeUpToday(day, text, today)),
    items: reply.items.map((item) => groundItem(item, text, today, lengths)),
  };
}
