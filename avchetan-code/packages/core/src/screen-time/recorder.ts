import type { ClientStore, ScreenTimeAdd } from '@avchetan/db/sqlite';
import { createLogger, localDate, type TimeZone, type UtcInstant } from '@avchetan/shared';
import { loadContextSettings } from '../context/settings';
import {
  DEFAULT_FOCUS_OPTIONS,
  EMPTY_FOCUS_STATE,
  type FocusState,
  findFocusBlocks,
  focusBlockFields,
} from './focus';
import { EMPTY_FOLLOW_STATE, type FollowState, followProjects } from './follow';
import { bucketsFrom, splitIntoHours } from './hours';
import { type IconSource, saveAppIcons } from './icons';
import { prepareSessions, type TakenSessions } from './sessions';
import { type CollectorConfig, collectorConfig, loadScreenTimeSettings } from './settings';
import { addSiteTime, dropSiteTime, siteTimeFrom, tidySiteTime } from './site-time';

const log = createLogger('screen-time');

const HOUR_MS = 60 * 60_000;

/** The PC's collector (src-tauri/src/screen_time/), as the recorder needs it. */
export type CollectorPort = {
  configure(config: CollectorConfig): Promise<void>;
  take(): Promise<TakenSessions>;
  ack(upTo: number): Promise<void>;
  forget(sinceMs: number): Promise<void>;
  /** The icons in the programs' own files (ADR-0041), as base64 PNGs. */
  icons: IconSource;
};

export type ScreenRecorderDeps = {
  store: ClientStore;
  collector: CollectorPort;
  timeZone: () => TimeZone;
};

export type SaveResult = {
  sessions: number;
  /** Sessions of a short visit still going, kept in the collector for the next save. */
  held: number;
  buckets: number;
  focusBlocks: number;
  /** The time just written, for the goals it counts toward. Never logged (rule 11). */
  added: ScreenTimeAdd[];
};

/**
 * Records the PC's screen time (docs/product/screen-time.md §2): takes the collector's sessions,
 * turns them into hours and focus blocks, writes them in one transaction through the repository,
 * then acknowledges them. One thing at a time: a save, a forget and a new configuration never
 * overlap.
 */
export function createScreenRecorder(deps: ScreenRecorderDeps) {
  const { store, collector } = deps;
  let focus: FocusState = EMPTY_FOCUS_STATE;
  let follow: FollowState = EMPTY_FOLLOW_STATE;
  /** Written but perhaps not acknowledged: a lost ack must not count them twice. */
  let writtenUpTo = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  /**
   * `final`: the stretch has ended (lock, sleep, quit, a pause or a settings change), so a visit
   * that was going on is judged now instead of held for the next save.
   */
  async function save(final: boolean): Promise<SaveResult> {
    const startedMs = Date.now();
    const taken = await collector.take();
    if (taken.dropped > 0) log.warn('screen time sessions dropped', { count: taken.dropped });
    const fresh = taken.sessions.filter((session) => session.seq > writtenUpTo);
    if (fresh.length === 0) {
      if (taken.upTo > 0) await collector.ack(taken.upTo);
      return { sessions: 0, held: 0, buckets: 0, focusBlocks: 0, added: [] };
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
      findSites: settings.enabled && settings.suggestSites,
    });
    const followOptions = { apps: settings.followApps, maxMs: settings.followMin * 60_000 };
    let followed = followProjects(prepared, follow, followOptions, final);
    const heldFrom = Math.min(...followed.held.map((session) => session.seq));
    if (followed.sessions.some((session) => session.seq > heldFrom)) {
      // Holding is safe only for the collector's last sessions; otherwise judge it now.
      followed = followProjects(prepared, follow, followOptions, true);
    }
    const buckets = bucketsFrom(followed.sessions, timeZone);
    const found = findFocusBlocks(followed.sessions, focus, {
      ...DEFAULT_FOCUS_OPTIONS,
      minMs: settings.focusMin * 60_000,
      gapMs: settings.idleCutoffMin * 60_000,
    });
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, buckets);
      await addSiteTime(store, tx, siteTimeFrom(followed.sessions, timeZone));
      for (const block of found.blocks) {
        await store.repos.screenTime.saveFocusBlock(tx, focusBlockFields(block, timeZone));
      }
    });
    // A held visit stays in the collector: only what came before it is acknowledged.
    const upTo =
      followed.held.length > 0
        ? Math.min(...followed.held.map((session) => session.seq)) - 1
        : taken.upTo;
    writtenUpTo = Math.max(writtenUpTo, upTo);
    focus = found.state;
    follow = followed.state;
    if (upTo > 0) await collector.ack(upTo);
    await saveAppIcons(store, buckets, collector.icons);
    const counts = {
      sessions: followed.sessions.length,
      held: followed.held.length,
      buckets: buckets.length,
      focusBlocks: found.blocks.length,
    };
    // Counts only: never an app, a title or a project (rule 11).
    log.info('screen time saved', { ...counts, durationMs: Date.now() - startedMs });
    return { ...counts, added: buckets };
  }

  async function configure(now: UtcInstant): Promise<CollectorConfig> {
    const [settings, context] = await Promise.all([
      loadScreenTimeSettings(store),
      loadContextSettings(store),
    ]);
    const config = collectorConfig(settings, context.pausedUntil, now, deps.timeZone());
    await collector.configure(config);
    await tidySiteTime(store, localDate(now, deps.timeZone()));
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
    const deleted = await store.write(async (tx) => {
      await dropSiteTime(store, tx, (row) => hours.has(`${row.loggedDate}|${row.hour}`));
      return store.repos.screenTime.forgetOwn(tx, [...hours.values()], since);
    });
    // A block still going may hold forgotten time; it starts again.
    focus = EMPTY_FOCUS_STATE;
    follow = EMPTY_FOLLOW_STATE;
    log.info('screen time forgot the last hour', deleted);
  }

  return {
    /** At the *Save every* interval and at midnight (`final` false), or when a stretch ends. */
    save: (final = false) => serial(() => save(final)),
    configure: (now: UtcInstant) => serial(() => configure(now)),
    forgetLastHour: (now: UtcInstant) => serial(() => forgetLastHour(now)),
  };
}

export type ScreenRecorder = ReturnType<typeof createScreenRecorder>;
