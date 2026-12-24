import type { ScreenTimeAdd } from '@avchetan/db/sqlite';
import { addDays, type LocalDate, type TimeZone } from '@avchetan/shared';
import { appKey, type PreparedSession } from './sessions';

/**
 * Screen time, steps 3 and 4 (docs/product/screen-time.md §3): sessions split into the local
 * hours they cover and added up per hour, app, project and context name. What a write adds to
 * `screen_buckets`.
 */

/** A visit shorter than this counts in the total, but not as a switch. */
export const SHORT_VISIT_MS = 15_000;

const MINUTE_MS = 60_000;

const partsFormatters = new Map<TimeZone, Intl.DateTimeFormat>();

function formatterFor(timeZone: TimeZone): Intl.DateTimeFormat {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The local date, hour and minute of an instant. */
export function localHourOf(ms: number, timeZone: TimeZone) {
  const parts = formatterFor(timeZone).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}` as LocalDate,
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
  };
}

/** The zone's offset from UTC at an instant, in minutes. */
function offsetMinutes(
  ms: number,
  timeZone: TimeZone,
  { date, hour, minute } = localHourOf(ms, timeZone),
): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  return Math.round((wall - (ms - (((ms % MINUTE_MS) + MINUTE_MS) % MINUTE_MS))) / MINUTE_MS);
}

/**
 * The next instant the local clock shows a new hour. Zone offsets are whole minutes, so local
 * seconds are UTC seconds; stepping by the local minute keeps half-hour zones (India) right.
 * A zone whose clocks change inside an hour (Chatham, at 02:45) is cut at the change, so no
 * piece runs past it into an hour of the new time.
 */
function nextHourStart(ms: number, timeZone: TimeZone): number {
  const local = localHourOf(ms, timeZone);
  const minuteStart = ms - (((ms % MINUTE_MS) + MINUTE_MS) % MINUTE_MS);
  const next = minuteStart + (60 - local.minute) * MINUTE_MS;
  const offset = offsetMinutes(ms, timeZone, local);
  if (offsetMinutes(next - MINUTE_MS, timeZone) === offset) return next;
  // The first whole minute with the new offset (changes happen on a minute, at most one an hour).
  let low = minuteStart; // still the old offset
  let high = next - MINUTE_MS; // already the new one
  while (high - low > MINUTE_MS) {
    const middle = low + Math.floor((high - low) / MINUTE_MS / 2) * MINUTE_MS;
    if (offsetMinutes(middle, timeZone) === offset) low = middle;
    else high = middle;
  }
  return high;
}

export type HourPiece = { date: LocalDate; hour: number; startMs: number; endMs: number };

/**
 * A stretch cut at each local hour: 10:50–11:20 is 10 minutes in 10:00 and 20 in 11:00; one
 * across midnight goes to both dates. When clocks go back, the repeated hour is one hour.
 */
export function splitIntoHours(startMs: number, endMs: number, timeZone: TimeZone): HourPiece[] {
  const pieces: HourPiece[] = [];
  let at = startMs;
  while (at < endMs) {
    const { date, hour } = localHourOf(at, timeZone);
    const end = Math.min(nextHourStart(at, timeZone), endMs);
    const last = pieces.at(-1);
    // The same hour again (a jump in the zone's rules): one piece.
    if (last && last.date === date && last.hour === hour && last.endMs === at) last.endMs = end;
    else pieces.push({ date, hour, startMs: at, endMs: end });
    at = end;
  }
  return pieces;
}

type Accumulator = {
  add: ScreenTimeAdd;
  activeMs: number;
  streakMs: number;
};

const bucketKey = (date: string, hour: number, session: PreparedSession) =>
  [
    date,
    hour,
    appKey(session.app),
    session.projectId ?? '',
    session.contextName?.toLowerCase() ?? '',
  ].join('|');

/**
 * Adds prepared sessions (oldest first) up into hourly buckets: seconds in front, visits of 15 s
 * or more (counted in the hour the visit started) and the longest unbroken stretch of one visit
 * inside the hour. A visit cut by a save goes on in the next write, which can only see its own
 * part: a short first part there isn't counted, and the streak is per write (the bucket keeps the
 * larger).
 */
export function bucketsFrom(
  sessions: readonly PreparedSession[],
  timeZone: TimeZone,
): ScreenTimeAdd[] {
  const buckets = new Map<string, Accumulator>();
  const bucketFor = (piece: HourPiece, session: PreparedSession) => {
    const key = bucketKey(piece.date, piece.hour, session);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        add: {
          loggedDate: piece.date,
          hour: piece.hour,
          app: session.app,
          appName: session.appName,
          projectId: session.projectId,
          contextName: session.contextName,
          tagPaths: [],
          activeSec: 0,
          switchCount: 0,
          maxStreakSec: 0,
        },
        activeMs: 0,
        streakMs: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.add.appName = session.appName;
    bucket.add.tagPaths = [...new Set([...bucket.add.tagPaths, ...session.tagPaths])];
    return { key, bucket };
  };

  // Visits: a session that doesn't continue the one before starts one.
  const visits: { first: PreparedSession; lengthMs: number }[] = [];
  const visitOf: number[] = [];
  for (const session of sessions) {
    if (!session.continues || visits.length === 0) {
      visits.push({ first: session, lengthMs: 0 });
    }
    const visit = visits.at(-1) as (typeof visits)[number];
    visit.lengthMs += session.endMs - session.startMs;
    visitOf.push(visits.length - 1);
  }

  let run: { visit: number; key: string; endMs: number; ms: number } | null = null;
  sessions.forEach((session, index) => {
    const visit = visitOf[index] as number;
    const pieces = splitIntoHours(session.startMs, session.endMs, timeZone);
    for (const piece of pieces) {
      const { key, bucket } = bucketFor(piece, session);
      const ms = piece.endMs - piece.startMs;
      bucket.activeMs += ms;
      run =
        run && run.visit === visit && run.key === key && run.endMs === piece.startMs
          ? { ...run, endMs: piece.endMs, ms: run.ms + ms }
          : { visit, key, endMs: piece.endMs, ms };
      bucket.streakMs = Math.max(bucket.streakMs, run.ms);
    }
    const first = visits[visit];
    if (first && first.first === session && !session.continues) {
      if (first.lengthMs >= SHORT_VISIT_MS && pieces[0]) {
        bucketFor(pieces[0], session).bucket.add.switchCount += 1;
      }
    }
  });

  return [...buckets.values()]
    .map(({ add, activeMs, streakMs }) => ({
      ...add,
      activeSec: Math.round(activeMs / 1000),
      maxStreakSec: Math.round(streakMs / 1000),
    }))
    .filter((add) => add.activeSec > 0 || add.switchCount > 0);
}

/** Late screen time is from 23:00 to 4:00; the hours after midnight belong to the night before. */
export const LATE_FROM_HOUR = 23;
export const NIGHT_ENDS_HOUR = 4;

export function isLateHour(hour: number): boolean {
  return hour >= LATE_FROM_HOUR || hour < NIGHT_ENDS_HOUR;
}

/** The day an hour of screen time belongs to: 1:00 on the 19th is the night of the 18th. */
export function screenDayOf(loggedDate: LocalDate, hour: number): LocalDate {
  return hour < NIGHT_ENDS_HOUR ? addDays(loggedDate, -1) : loggedDate;
}
