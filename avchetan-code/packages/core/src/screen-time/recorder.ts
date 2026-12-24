import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger, type TimeZone, type UtcInstant } from '@avchetan/shared';
import { loadContextSettings } from '../context/settings';
import {
  DEFAULT_FOCUS_OPTIONS,
  EMPTY_FOCUS_STATE,
  type FocusState,
  findFocusBlocks,
  focusBlockFields,
} from './focus';
import { bucketsFrom, splitIntoHours } from './hours';
import { prepareSessions, type TakenSessions } from './sessions';
import { type CollectorConfig, collectorConfig, loadScreenTimeSettings } from './settings';

const log = createLogger('screen-time');

const HOUR_MS = 60 * 60_000;

/** The PC's collector (src-tauri/src/screen_time.rs), as the recorder needs it. */
export type CollectorPort = {
  configure(config: CollectorConfig): Promise<void>;
  take(): Promise<TakenSessions>;
  ack(upTo: number): Promise<void>;
  forget(sinceMs: number): Promise<void>;
};

export type ScreenRecorderDeps = {
  store: ClientStore;
  collector: CollectorPort;
  timeZone: () => TimeZone;
};

export type SaveResult = { sessions: number; buckets: number; focusBlocks: number };

/**
 * Records the PC's screen time (docs/product/screen-time.md §2): takes the collector's sessions,
 * turns them into hours and focus blocks, writes them in one transaction through the repository,
 * then acknowledges them. One thing at a time: a save, a forget and a new configuration never
 * overlap.
 */
export function createScreenRecorder(deps: ScreenRecorderDeps) {
  const { store, collector } = deps;
  let focus: FocusState = EMPTY_FOCUS_STATE;
  /** Written but perhaps not acknowledged: a lost ack must not count them twice. */
  let writtenUpTo = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  async function save(): Promise<SaveResult> {
    const startedMs = Date.now();
    const taken = await collector.take();
    if (taken.dropped > 0) log.warn('screen time sessions dropped', { count: taken.dropped });
    const fresh = taken.sessions.filter((session) => session.seq > writtenUpTo);
    if (fresh.length === 0) {
      if (taken.upTo > 0) await collector.ack(taken.upTo);
      return { sessions: 0, buckets: 0, focusBlocks: 0 };
    }
    const [settings, context, rules, ignored] = await Promise.all([
      loadScreenTimeSettings(store),
      loadContextSettings(store),
      store.repos.contextRules.listEnabled(store.db),
      store.repos.screenTime.listIgnoredApps(store.db),
    ]);
    const timeZone = deps.timeZone();
    const prepared = prepareSessions(fresh, {
      denyList: context.denyList,
      ignoredApps: ignored.map((row) => row.app),
      rules,
      neverNameApps: settings.neverNameApps,
    });
    const buckets = bucketsFrom(prepared, timeZone);
    const found = findFocusBlocks(prepared, focus, {
      ...DEFAULT_FOCUS_OPTIONS,
      minMs: settings.focusMin * 60_000,
      gapMs: settings.idleCutoffMin * 60_000,
    });
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, buckets);
      for (const block of found.blocks) {
        await store.repos.screenTime.saveFocusBlock(tx, focusBlockFields(block, timeZone));
      }
    });
    writtenUpTo = Math.max(writtenUpTo, taken.upTo);
    focus = found.state;
    await collector.ack(taken.upTo);
    const result = {
      sessions: fresh.length,
      buckets: buckets.length,
      focusBlocks: found.blocks.length,
    };
    // Counts only: never an app, a title or a project (rule 11).
    log.info('screen time saved', { ...result, durationMs: Date.now() - startedMs });
    return result;
  }

  async function configure(now: UtcInstant): Promise<CollectorConfig> {
    const [settings, context] = await Promise.all([
      loadScreenTimeSettings(store),
      loadContextSettings(store),
    ]);
    const config = collectorConfig(settings, context.pausedUntil, now, deps.timeZone());
    await collector.configure(config);
    return config;
  }

  /** **Forget the last hour**: what is held and what was written since then, on this PC. */
  async function forgetLastHour(now: UtcInstant): Promise<void> {
    const nowMs = Date.parse(now);
    const sinceMs = nowMs - HOUR_MS;
    await collector.forget(sinceMs);
    const hours = new Map<string, { loggedDate: string; hour: number }>();
    for (const piece of splitIntoHours(sinceMs, nowMs, deps.timeZone())) {
      hours.set(`${piece.date}|${piece.hour}`, { loggedDate: piece.date, hour: piece.hour });
    }
    const since = new Date(sinceMs).toISOString();
    const deleted = await store.write((tx) =>
      store.repos.screenTime.forgetOwn(tx, [...hours.values()], since),
    );
    // A block still going may hold forgotten time; it starts again.
    focus = EMPTY_FOCUS_STATE;
    log.info('screen time forgot the last hour', deleted);
  }

  return {
    save: () => serial(save),
    configure: (now: UtcInstant) => serial(() => configure(now)),
    forgetLastHour: (now: UtcInstant) => serial(() => forgetLastHour(now)),
  };
}

export type ScreenRecorder = ReturnType<typeof createScreenRecorder>;
