import {
  type CollectorPort,
  createScreenRecorder,
  loadScreenTimeSettings,
  type ScreenTimeSettings,
  takeGoalNotices,
} from '@avchetan/core';
import type { ClientStore, ScreenTimeAdd } from '@avchetan/db/sqlite';
import {
  type Cancel,
  createLogger,
  localDate,
  msUntilNextDay,
  type Scheduler,
  type TimeZone,
  toAppError,
} from '@avchetan/shared';
import { loadAppLock } from './app-lock';

const log = createLogger('screen-time');

export type ScreenTimeDeps = {
  store: ClientStore;
  scheduler: Scheduler;
  collector: CollectorPort;
  timeZone: () => TimeZone;
  /** Screen time was written: other windows look again. */
  announce: () => void;
  /** Shows a goal's notification; clicking it opens Screen time. */
  notifyGoal: (title: string) => Promise<unknown>;
};

/**
 * Screen time on the PC (docs/product/screen-time.md §1–2), run by the dock: tells the collector
 * the settings, saves at the *Save every* interval and at midnight, and on request (lock, sleep,
 * quit, a settings change such as the pause). Nothing runs while it is off.
 */
export function startScreenTime(deps: ScreenTimeDeps) {
  const { store, scheduler } = deps;
  const recorder = createScreenRecorder({
    store,
    collector: deps.collector,
    timeZone: deps.timeZone,
  });
  let saving: { every: number; cancel: Cancel } | null = null;
  let midnight: Cancel | null = null;

  /** After a save: goals this PC's new time took part in passing or reaching (ADR-0042). */
  async function tellGoals(added: readonly ScreenTimeAdd[]): Promise<void> {
    try {
      const today = localDate(store.clock.now(), deps.timeZone());
      const { enabled } = await loadAppLock(store);
      const titles = await takeGoalNotices(store, { added, today, hideNames: enabled });
      for (const title of titles) await deps.notifyGoal(title);
    } catch (error) {
      log.warn('could not notify about a goal', { code: toAppError(error).code });
    }
  }

  /**
   * `final` (the default: lock, sleep, quit, a pause or a settings change) ends the stretch, so
   * a short visit to an app that follows your project is judged now; the timer and midnight pass
   * false, and a visit still going waits for a later save.
   */
  async function save(final = true): Promise<void> {
    try {
      const saved = await recorder.save(final);
      if (saved.buckets > 0 || saved.focusBlocks > 0) deps.announce();
      await tellGoals(saved.added);
    } catch (error) {
      // Held in the collector until the next save.
      log.warn('screen time not saved', { code: toAppError(error).code });
    }
  }

  function stopTimers() {
    saving?.cancel();
    saving = null;
    midnight?.();
    midnight = null;
  }

  function atMidnight() {
    midnight?.();
    // A second past it, so the new day has begun; the hours ahead are sent again too.
    const wait = msUntilNextDay(store.clock.now(), deps.timeZone()) + 1_000;
    midnight = scheduler.after(wait, () => {
      void save(false).then(() => refresh(false));
    });
  }

  /** At start and after any settings change (the pause included). */
  async function refresh(final = true): Promise<ScreenTimeSettings | null> {
    try {
      const settings = await loadScreenTimeSettings(store);
      await recorder.configure(store.clock.now());
      // Paused, outside the hours or turned off: what was held is written now.
      await save(final);
      if (!settings.enabled) {
        stopTimers();
        return settings;
      }
      const every = settings.saveEveryMin * 60_000;
      if (saving?.every !== every) {
        saving?.cancel();
        saving = { every, cancel: scheduler.every(every, () => void save(false)) };
      }
      atMidnight();
      return settings;
    } catch (error) {
      log.warn('screen time not configured', { code: toAppError(error).code });
      return null;
    }
  }

  async function forgetLastHour(): Promise<void> {
    try {
      await recorder.forgetLastHour(store.clock.now());
      deps.announce();
    } catch (error) {
      log.warn('could not forget the last hour', { code: toAppError(error).code });
    }
  }

  return { refresh, save, forgetLastHour, stop: stopTimers };
}

export type ScreenTimeService = ReturnType<typeof startScreenTime>;
