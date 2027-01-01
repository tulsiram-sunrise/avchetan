import {
  type LocalDate,
  type LocalTime,
  type PlanReply,
  type PlanReplyItem,
  weekdayOf,
} from '@avchetan/shared';
import { minuteOfDay, planTime } from './minutes';

/**
 * Checks what the AI read against the words that were typed. Small models fill in a start time
 * or "today" that nobody said, and put a typed length where their guess goes. What is dropped
 * here is only a detail: the item stays, and the preview shows it for the person to change.
 */

const NOON = 12 * 60;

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

/** A time whose hour was typed, on the full hour when its minutes weren't; "" for any other. */
function saidTime(time: LocalTime | '', text: string): LocalTime | '' {
  if (!time || !saysHour(time, text)) return '';
  const minutes = minuteOfDay(time) % 60;
  const said =
    minutes === 0 ||
    (text.match(/\d+/g) ?? []).some((each) => Number(each) % 100 === minutes) ||
    /\b(?:half|quarter)\b/.test(text);
  return said ? time : planTime(minuteOfDay(time) - minutes);
}

/**
 * "7 to 9 pm" that came back as 07:00 to 21:00 is the evening: the one "pm" is for both. Not when
 * the first number is the larger, as in "10 to 6 pm".
 */
function eveningStart(from: LocalTime, to: LocalTime, text: string): LocalTime {
  const minutes = (hour = '', minute = '0') => (Number(hour) % 12) * 60 + Number(minute);
  const range =
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:to|till?|until|-|–)\s*(\d{1,2})(?:[:.](\d{2}))?\s*p\.?m\b/g;
  const meant = [...text.matchAll(range)].some(([, hour, minute, endHour, endMinute]) => {
    const [start, end] = [minutes(hour, minute), minutes(endHour, endMinute)];
    return start < end && minuteOfDay(from) === start && minuteOfDay(to) === end + NOON;
  });
  return meant ? planTime(minuteOfDay(from) + NOON) : from;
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

const partsOf = (text: string) => text.split(/[,;.](?!\d)|\n/);

/** The one length typed between the same commas as the item, as in "25 minutes of piano". */
function lengthBeside(title: string, text: string): number | null {
  const parts = partsOf(text).filter((each) => each.includes(title.toLowerCase()));
  const lengths = parts.length === 1 ? [...typedLengths(parts[0] ?? '')] : [];
  return lengths.length === 1 ? (lengths[0] ?? null) : null;
}

/** A typed length the model missed: beside the item, or its guess, if no other item has it. */
function missedLength(item: PlanReplyItem, text: string, free: Set<number>): number {
  // One with an end, such as "7 to 8", has its length from that.
  if (item.minutes > 0 || item.until) return item.minutes;
  const length = [lengthBeside(item.title, text), item.guess].find(
    (each) => each !== null && free.has(each),
  );
  if (!length) return 0;
  free.delete(length);
  return length;
}

/**
 * Whether the time's hour stands only beside other things: in "gym at 5pm, call the bank" the 5
 * is the gym's. An item whose own words don't say where it stands keeps its time.
 */
function isAnothersTime(time: LocalTime | '', item: PlanReplyItem, all: Parts): boolean {
  if (!time) return false;
  const own = all.parts.filter((part) => part.includes(item.title.toLowerCase()));
  if (own.length === 0 || own.some((part) => saysHour(time, part))) return false;
  const others = all.titles.filter((title) => title !== item.title.toLowerCase());
  return all.parts
    .filter((part) => saysHour(time, part))
    .every((part) => others.some((title) => part.includes(title)));
}

type Parts = { parts: string[]; titles: string[] };

function groundItem(
  item: PlanReplyItem,
  all: Parts,
  text: string,
  today: LocalDate,
  free: Set<number>,
): PlanReplyItem {
  const own = (time: LocalTime | '') =>
    isAnothersTime(time, item, all) ? '' : saidTime(time, text);
  const [at, until] = [own(item.at), own(item.until)];
  return {
    ...item,
    minutes: missedLength({ ...item, until }, text, free),
    at: at && until ? eveningStart(at, until, text) : at,
    until,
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
  const all = {
    parts: partsOf(text),
    titles: reply.items.map((item) => item.title.toLowerCase()),
  };
  for (const { minutes } of reply.items) lengths.delete(minutes);
  return {
    ...reply,
    days: reply.days.filter((day) => !isMadeUpToday(day, text, today)),
    free: reply.free.map(({ from, to }) => ({ from: eveningStart(from, to, text), to })),
    items: reply.items.map((item) => groundItem(item, all, text, today, lengths)),
  };
}
