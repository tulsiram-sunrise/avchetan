import { appIconPngSchema } from '@avchetan/db';
import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { createLogger, type TimeZone } from '@avchetan/shared';
import { z } from 'zod';
import { PHONE_FOLLOW_APPS } from './phone-apps';
import { loadScreenTimeSettings, saveScreenTimeSettings } from './settings';
import {
  PHONE_PASSWORD_MANAGERS,
  readUsage,
  type UsageEvent,
  type UsageState,
  usageEventSchema,
  usageStateSchema,
} from './usage';

const log = createLogger('screen-time');

const HOUR_MS = 60 * 60_000;

/** Android's side (apps/mobile/modules/screen-usage), as the recorder needs it. */
export type UsagePort = {
  /** Whether *Usage access* is on for Avchetan in Android's settings. */
  hasAccess(): boolean;
  /** The events from `fromMs` up to `untilMs`; checked here, whatever Android hands over. */
  events(fromMs: number, untilMs: number): Promise<unknown>;
  /** The phone's home screens and Avchetan itself, by package name. */
  notCounted(): Promise<string[]>;
  /** Android's label for each package it can name. */
  labels(apps: readonly string[]): Promise<Record<string, string>>;
  /** Each package's icon as a base64 PNG (ADR-0041), for those that have one. */
  icons(apps: readonly string[]): Promise<Record<string, string>>;
};

export type UsageRecorderDeps = {
  store: ClientStore;
  usage: UsagePort;
  timeZone: () => TimeZone;
  /** The phone's clock, which the events carry; not `clock.now()`, which never goes back. */
  nowMs: () => number;
};

/** Where the last read stopped; null (nothing stored) until it is first turned on. */
const READ_UNTIL = defineSetting('screen.phone_read_until', usageStateSchema.nullable(), null);

/** The last stretch Android had forgotten before it was read, for the card's note. */
export const USAGE_GAP_SETTING = defineSetting(
  'screen.phone_gap',
  z.object({ fromMs: z.int(), toMs: z.int() }).nullable(),
  null,
);

/** Apps the phone never records, not even their name: password managers to start with. */
export const PHONE_NEVER_APPS_SETTING = defineSetting(
  'screen.phone_never_apps',
  z.array(z.string().min(1)),
  [...PHONE_PASSWORD_MANAGERS],
);

export type UsageReadResult = {
  status: 'read' | 'off' | 'no_access';
  buckets: number;
};

const eventsSchema = z.array(usageEventSchema);

const appsIn = (events: readonly UsageEvent[], state: UsageState): string[] => {
  const apps = new Set(events.flatMap((event) => (event.kind === 'front' ? [event.app] : [])));
  if (state.front) apps.add(state.front);
  return [...apps];
};

/**
 * Records the phone's screen time (docs/product/phone-screen-time.md §1): reads Android's events
 * since the last read and adds the new time, with where it stopped, in one transaction. One thing
 * at a time: the background task and opening the app may both ask.
 */
export function createUsageRecorder({ store, usage, timeZone, nowMs }: UsageRecorderDeps) {
  let queue: Promise<unknown> = Promise.resolve();

  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  /** Saves the icons that are new or changed. A picture that can't be used only costs its icon. */
  async function saveIcons(apps: readonly string[]): Promise<void> {
    const usable = Object.entries(await usage.icons(apps)).filter(
      ([, png]) => appIconPngSchema.safeParse(png).success,
    );
    if (usable.length === 0) return;
    await store.write(async (tx) => {
      for (const [app, png] of usable) await store.repos.appIcons.save(tx, app, png);
    });
  }

  async function read(final = false): Promise<UsageReadResult> {
    const settings = await loadScreenTimeSettings(store);
    if (!settings.enabled) return { status: 'off', buckets: 0 };
    if (!usage.hasAccess()) return { status: 'no_access', buckets: 0 };

    const startedMs = Date.now();
    const untilMs = nowMs();
    const state = (await READ_UNTIL.load(store.db)) ?? { readUntilMs: untilMs, front: null };
    // The hour before too: it says which app was in front when the last read stopped.
    const events = eventsSchema.parse(await usage.events(state.readUntilMs - HOUR_MS, untilMs));
    const [notCounted, never, ignored, rules, labels] = await Promise.all([
      usage.notCounted(),
      PHONE_NEVER_APPS_SETTING.load(store.db),
      store.repos.screenTime.listIgnoredApps(store.db),
      store.repos.contextRules.listEnabled(store.db),
      usage.labels(appsIn(events, state)),
    ]);
    const result = readUsage(events, state, {
      untilMs,
      timeZone: timeZone(),
      notCounted: [...notCounted, ...never],
      ignoredApps: ignored.map((row) => row.app),
      rules,
      labels,
      follow: {
        apps: PHONE_FOLLOW_APPS,
        maxMs: settings.followMin * 60_000,
        gapMs: settings.followMin * 60_000,
      },
      final,
    });
    await store.write(async (tx) => {
      const now = store.clock.now();
      await store.repos.screenTime.addTime(tx, result.buckets);
      await READ_UNTIL.save(tx, result.state, now);
      if (result.gap) await USAGE_GAP_SETTING.save(tx, result.gap, now);
    });
    // Counts only: never an app (rule 11).
    log.info('phone screen time saved', {
      events: events.length,
      buckets: result.buckets.length,
      durationMs: Date.now() - startedMs,
    });
    const apps = [...new Set(result.buckets.map((bucket) => bucket.app))];
    if (apps.length > 0) {
      await saveIcons(apps).catch(() => log.warn('could not save app icons'));
    }
    return { status: 'read', buckets: result.buckets.length };
  }

  /**
   * Turns the phone's screen time on or off. On always starts from this moment, so the time it
   * was off is never recorded, though Android still has its events.
   */
  async function setEnabled(enabled: boolean): Promise<void> {
    // What was used until now, while it was still on.
    if (!enabled) await read(true).catch(() => log.warn('could not read the last screen time'));
    // Before the switch: once it is on, a read must find where to start.
    else {
      const start = { readUntilMs: nowMs(), front: null };
      await store.write((tx) => READ_UNTIL.save(tx, start, store.clock.now()));
    }
    await saveScreenTimeSettings(store, { enabled });
  }

  return {
    read: () => serial(() => read()),
    setEnabled: (enabled: boolean) => serial(() => setEnabled(enabled)),
  };
}

export type UsageRecorder = ReturnType<typeof createUsageRecorder>;
