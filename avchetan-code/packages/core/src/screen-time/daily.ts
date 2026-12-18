import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from './hours';

/**
 * Screen time per day, for trends and patterns (docs/product/screen-time.md#7-trends-patterns-
 * and-rule-suggestions). Late time belongs to a night: the evening from 23:00 and the next
 * morning until 04:00.
 */

/** Trend keys of their own, so an activity someone logged as "2 h screen time" never mixes in. */
export const SCREEN_TREND_KEYS = {
  total: 'screen_time_pc_min',
  late: 'late_screen_time_pc_min',
} as const;

export const isScreenTrendKey = (key: string | null): boolean =>
  key === SCREEN_TREND_KEYS.total || key === SCREEN_TREND_KEYS.late;

type DayRow = { activeSec: number; eveningSec: number; morningSec: number };

async function dayRows(store: ClientStore, from: LocalDate, to: LocalDate) {
  const rows = await store.repos.screenTime.dailyTotals(store.db, {
    from,
    to,
    eveningFrom: LATE_FROM_HOUR,
    morningUntil: NIGHT_ENDS_HOUR,
  });
  return new Map<string, DayRow>(rows.map((row) => [row.loggedDate, row]));
}

/** Seconds after 23:00 on the night that starts on `evening`. */
function nightSec(rows: ReadonlyMap<string, DayRow>, evening: LocalDate): number {
  return (rows.get(evening)?.eveningSec ?? 0) + (rows.get(addDays(evening, 1))?.morningSec ?? 0);
}

const minutes = (seconds: number) => Math.round(seconds / 60);

/**
 * One point per day with screen time, in minutes, as trends read activities: the day's total,
 * or the late time of the night that starts that evening.
 */
export async function screenTrendPoints(
  store: ClientStore,
  key: string,
  from: LocalDate,
  to: LocalDate,
): Promise<{ date: LocalDate; value: number }[]> {
  const rows = await dayRows(store, from, addDays(to, 1));
  const points: { date: LocalDate; value: number }[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const seconds =
      key === SCREEN_TREND_KEYS.late ? nightSec(rows, day) : (rows.get(day)?.activeSec ?? 0);
    if (seconds >= 60) points.push({ date: day, value: minutes(seconds) });
  }
  return points;
}

/** How many days from `from` to `to` have screen time, for the trend's list of numbers. */
export async function screenTrendKeys(
  store: ClientStore,
  from: LocalDate,
  to: LocalDate,
): Promise<{ key: string; count: number }[]> {
  const [total, late] = await Promise.all([
    screenTrendPoints(store, SCREEN_TREND_KEYS.total, from, to),
    screenTrendPoints(store, SCREEN_TREND_KEYS.late, from, to),
  ]);
  return [
    { key: SCREEN_TREND_KEYS.total, count: total.length },
    { key: SCREEN_TREND_KEYS.late, count: late.length },
  ].filter((row) => row.count > 0);
}

/** A day's screen time as patterns read it; the late time is the night *before* that day. */
export type ScreenDayFact = { screenMin: number; lateMin: number; focusBlocks: number };

/** Screen facts for each day from `from` to `to` that had screen time or a late night before. */
export async function screenDayFacts(
  store: ClientStore,
  from: LocalDate,
  to: LocalDate,
): Promise<Map<LocalDate, ScreenDayFact>> {
  const [rows, blocks] = await Promise.all([
    dayRows(store, addDays(from, -1), to),
    store.repos.screenTime.listFocusBlocks(store.db, from, to),
  ]);
  const facts = new Map<LocalDate, ScreenDayFact>();
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const screenSec = rows.get(day)?.activeSec ?? 0;
    const lateSec = nightSec(rows, addDays(day, -1));
    if (screenSec === 0 && lateSec === 0) continue;
    facts.set(day, {
      screenMin: minutes(screenSec),
      lateMin: minutes(lateSec),
      focusBlocks: blocks.filter((block) => block.loggedDate === day).length,
    });
  }
  return facts;
}
