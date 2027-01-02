import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { addDays, createLogger, type LocalDate, toAppError } from '@avchetan/shared';
import { z } from 'zod';
import type { UsageCommand, UsageName, UsagePage } from './names';

const log = createLogger('usage');

/** **Count what I use**, kept per device. */
export const USAGE_COUNT_SETTING = defineSetting('usage.count', z.boolean(), true);

/** Days of counts kept, today included. */
export const USAGE_KEPT_DAYS = 90;

/** Coming back to the same page sooner than this isn't opening it again. */
const SAME_PAGE_MS = 60_000;

export type UsageCounter = {
  /** A page came on screen. */
  page(page: UsagePage): void;
  /** A command did its work. */
  command(command: UsageCommand): void;
};

/**
 * Counts pages opened and commands used on this device (docs/product/simpler-v0.13.0.md §9).
 * Nobody waits for it, and a count that can't be saved is only logged.
 */
export function createUsageCounter(deps: {
  store: ClientStore;
  today: () => LocalDate;
  nowMs: () => number;
}): UsageCounter {
  const { store, today, nowMs } = deps;
  let last: { page: UsagePage; at: number } | null = null;

  async function add(name: UsageName): Promise<void> {
    if (!(await USAGE_COUNT_SETTING.load(store.db))) return;
    const day = today();
    const keepFrom = addDays(day, 1 - USAGE_KEPT_DAYS);
    await store.write((tx) => store.usage.addUsage(tx, { day, name, keepFrom }));
  }
  const count = (name: UsageName) =>
    void add(name).catch((error) =>
      log.warn('could not count a use', { code: toAppError(error).code }),
    );

  return {
    page(page) {
      const at = nowMs();
      if (last?.page === page && at - last.at < SAME_PAGE_MS) return;
      last = { page, at };
      count(`page:${page}`);
    },
    command: (command) => count(`command:${command}`),
  };
}

export async function setUsageCounting(store: ClientStore, on: boolean): Promise<void> {
  await store.write((tx) => USAGE_COUNT_SETTING.save(tx, on, store.clock.now()));
}

/** **Clear**: forgets the pages and commands counted. Entries and other rows stay. */
export async function clearUsageCounts(store: ClientStore): Promise<void> {
  await store.write((tx) => store.usage.clearUsage(tx));
}
