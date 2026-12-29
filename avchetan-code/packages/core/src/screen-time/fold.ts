import type { ClientStore } from '@avchetan/db/sqlite';
import {
  addDays,
  type Cancel,
  createLogger,
  type LocalDate,
  type Scheduler,
  toAppError,
} from '@avchetan/shared';

/**
 * Folds this device's old hours into days (ADR-0043, docs/product/screen-time-goals.md §6): once
 * a day, and also with screen time turned off, as its old hours are still there. A minute's check
 * is a date comparison; it catches midnight and a PC waking from sleep alike.
 */

/** Days whose hours are kept; an older day has one row per app, project and name. */
export const FOLD_AFTER_DAYS = 90;
/** On the Screen time card, where a folded day's bars were. */
export const HOURS_KEPT_TEXT = `Hours are kept for ${FOLD_AFTER_DAYS} days.`;

/** A day is one short transaction; the first time, months of days wait. */
const DAYS_PER_RUN = 5;
const CHECK_EVERY_MS = 60_000;
const PULLED_WITHIN_MS = 24 * 60 * 60_000;

const log = createLogger('screen-time');

/**
 * A device that syncs folds only after a recent pull. One that was removed may have missed that
 * its old time was deleted; folding would send that time again as something new.
 */
async function hasHeard({ sync, clock }: ClientStore): Promise<boolean> {
  if (!(await sync.getState('server_id'))) return true;
  const pulledAt = await sync.getState('last_pull_at');
  return !!pulledAt && Date.parse(clock.now()) - Date.parse(pulledAt) < PULLED_WITHIN_MS;
}

/** Folds a few of the oldest days. `more` says to go on at the next check. */
export async function foldScreenTime(
  store: ClientStore,
  today: LocalDate,
): Promise<{ changed: boolean; more: boolean }> {
  const { screenTime } = store.repos;
  if (!(await hasHeard(store))) return { changed: false, more: true };
  const days = await screenTime.daysToFold(
    store.db,
    addDays(today, -FOLD_AFTER_DAYS),
    DAYS_PER_RUN,
  );
  let hours = 0;
  let rows = 0;
  for (const day of days) {
    const folded = await store.write((tx) => screenTime.foldDay(tx, day));
    hours += folded.hours;
    rows += folded.rows;
  }
  // Counts only: never an app (rule 11).
  if (days.length > 0) {
    log.info('old screen time folded', { days: days.length, hours, rows });
  }
  return { changed: days.length > 0, more: days.length === DAYS_PER_RUN };
}

export function startScreenTimeFolding(options: {
  store: ClientStore;
  scheduler: Scheduler;
  today: () => LocalDate;
  /** After days were folded, so what is shown can refresh. */
  onFolded?: () => void;
}): Cancel {
  let done: LocalDate | null = null;
  let running = false;

  async function tick(): Promise<void> {
    const today = options.today();
    if (today === done || running) return;
    running = true;
    try {
      const { changed, more } = await foldScreenTime(options.store, today);
      if (!more) done = today;
      if (changed) options.onFolded?.();
    } catch (error) {
      // Tried again at the next check.
      log.warn('old screen time not folded', { code: toAppError(error).code });
    } finally {
      running = false;
    }
  }

  void tick();
  return options.scheduler.every(CHECK_EVERY_MS, () => void tick());
}
