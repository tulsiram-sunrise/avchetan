import type { ScreenTimeAdd } from '@avchetan/db/sqlite';
import type { TimeZone } from '@avchetan/shared';
import { z } from 'zod';
import type { ContextRuleInput } from '../context/rules';
import { EMPTY_FOLLOW_STATE, type FollowOptions, followProjects } from './follow';
import { bucketsFrom } from './hours';
import { phoneRules } from './phone-apps';
import { prepareSessions, type ScreenSession } from './sessions';

/**
 * The phone's screen time (docs/product/phone-screen-time.md §1): Android's usage events turned
 * into the same hourly buckets the PC writes. An app's time runs from when it comes to the front
 * until another app does or the screen turns off. Pure: the phone's module hands over the events.
 */

const DAY_MS = 24 * 60 * 60_000;

/** How long Android surely keeps its usage events; older ones may be gone. */
export const USAGE_KEPT_MS = 7 * DAY_MS;

/** A hole shorter than this may just be a phone nobody used, so nothing is said about it. */
const MIN_GAP_MS = DAY_MS;

export const usageEventSchema = z.discriminatedUnion('kind', [
  /** An app came to the front. */
  z.object({ kind: z.literal('front'), atMs: z.int(), app: z.string().min(1) }),
  /** The screen turned off, or the phone shut down or started. */
  z.object({ kind: z.literal('off'), atMs: z.int() }),
]);
export type UsageEvent = z.infer<typeof usageEventSchema>;

/** Where one read hands over to the next. */
export const usageStateSchema = z.object({
  /** Time before this is already written. */
  readUntilMs: z.int(),
  /** The app in front at that moment; null for none, or one that isn't counted. */
  front: z.string().min(1).nullable(),
  /** The project the visit before was for (follow.ts). */
  follow: z
    .object({
      previousProject: z.string().nullable(),
      visit: z.object({ app: z.string(), followed: z.boolean() }).nullable(),
      endMs: z.int().exactOptional(),
    })
    .optional(),
});
export type UsageState = z.infer<typeof usageStateSchema>;

/**
 * Android's own screens: never counted and never shown anywhere, so they aren't rows in ignored
 * apps. The home screen differs by phone, so the caller adds it. Keyboards need no entry: Android
 * never reports one as the app in front.
 */
export const ANDROID_OWN_SCREENS: readonly string[] = [
  'android',
  'com.android.systemui',
  'com.android.keyguard',
  'com.android.intentresolver',
  'com.android.permissioncontroller',
  'com.google.android.permissioncontroller',
  'com.android.packageinstaller',
  'com.google.android.packageinstaller',
];

/**
 * Password managers: nothing at all is recorded for them, not even the name, as on the PC
 * (`DEFAULT_DENY_LIST`). The list the phone starts with.
 */
export const PHONE_PASSWORD_MANAGERS: readonly string[] = [
  'com.onepassword.android',
  'com.agilebits.onepassword',
  'com.x8bit.bitwarden',
  'com.dashlane',
  'com.lastpass.lpandroid',
  'keepass2android.keepass2android',
  'keepass2android.keepass2android_nonet',
  'com.kunzisoft.keepass.free',
  'com.kunzisoft.keepass.libre',
  'com.android.keepass',
  'proton.android.pass',
  'com.callpod.android_apps.keeper',
  'com.nordpass.android.app.password.manager',
  'io.enpass.app',
  'com.siber.roboform',
  'com.samsung.android.samsungpass',
];

export type UsageOptions = {
  untilMs: number;
  timeZone: TimeZone;
  /** The phone's home screens, Avchetan itself and password managers, by package name. */
  notCounted: readonly string[];
  /** The synced ignore list (`screen_ignored_apps`): never written. */
  ignoredApps: readonly string[];
  /** Enabled rules, oldest first. Only app rules apply: the phone has no titles. */
  rules: readonly ContextRuleInput[];
  /** Apps that follow your project, and for how long a visit; none when absent. */
  follow?: FollowOptions;
  /** The last read before it is turned off: a visit still going is judged now, not held. */
  final?: boolean;
  /** Android's label for each package; one without a label shows its package name. */
  labels: Readonly<Record<string, string>>;
};

export type UsageGap = { fromMs: number; toMs: number };

export type UsageRead = {
  /** Only time since the last read, for `addTime`. */
  buckets: ScreenTimeAdd[];
  /** Time Android no longer had events for (*The phone didn't record from 2 March to 9 March*). */
  gap: UsageGap | null;
  /** Saved with the buckets, in the same transaction, so no time is counted twice. */
  state: UsageState;
};

/** The time since the last read that Android has forgotten, if it is worth mentioning. */
function gapSince(events: readonly UsageEvent[], fromMs: number, untilMs: number): UsageGap | null {
  const surelyKept = untilMs - USAGE_KEPT_MS;
  const toMs = Math.min(events[0]?.atMs ?? surelyKept, surelyKept);
  return toMs - fromMs >= MIN_GAP_MS ? { fromMs, toMs } : null;
}

const NO_FOLLOW: FollowOptions = { apps: [], maxMs: 0 };

type Front = { app: string; sinceMs: number };

/** One session per visit, cut to `fromMs`–`untilMs`, and the app in front at the end. */
function visitsIn(
  events: readonly UsageEvent[],
  start: { fromMs: number; front: string | null },
  untilMs: number,
  labels: UsageOptions['labels'],
  isCounted: (app: string) => boolean,
): { sessions: ScreenSession[]; front: string | null } {
  const sessions: ScreenSession[] = [];
  let front: Front | null =
    start.front !== null && isCounted(start.front)
      ? { app: start.front, sinceMs: Number.NEGATIVE_INFINITY }
      : null;

  const endVisit = (atMs: number) => {
    if (!front) return;
    const startedAtMs = Math.max(front.sinceMs, start.fromMs);
    if (atMs <= startedAtMs) return;
    sessions.push({
      seq: sessions.length,
      startedAtMs,
      endedAtMs: atMs,
      app: front.app,
      appName: labels[front.app] ?? front.app,
      title: '',
      watching: false,
      // Its first part was written by an earlier read: not another visit.
      continues: front.sinceMs < start.fromMs,
    });
  };

  for (const event of events) {
    // One at `untilMs` itself is the next read's first.
    if (event.atMs >= untilMs) break;
    // Another screen of the same app: the visit goes on.
    if (event.kind === 'front' && event.app === front?.app) continue;
    endVisit(event.atMs);
    front =
      event.kind === 'front' && isCounted(event.app)
        ? { app: event.app, sinceMs: event.atMs }
        : null;
  }
  endVisit(untilMs);
  return { sessions, front: front?.app ?? null };
}

/**
 * Reads the events since the last read into hourly buckets. Events from before it (the caller
 * asks Android for the whole current hour again) only say which app was in front; their time is
 * already written.
 */
export function readUsage(
  events: readonly UsageEvent[],
  state: UsageState,
  options: UsageOptions,
): UsageRead {
  const { untilMs, timeZone } = options;
  if (untilMs <= state.readUntilMs) {
    // The phone's clock was put back: go on from there instead of waiting for it to catch up.
    return { buckets: [], gap: null, state: { ...state, readUntilMs: untilMs } };
  }
  const sorted = [...events].sort((a, b) => a.atMs - b.atMs);
  const gap = gapSince(sorted, state.readUntilMs, untilMs);
  // Events may be missing after the last read: the app in front then says nothing about now.
  const mayMiss = state.readUntilMs < untilMs - USAGE_KEPT_MS;

  const skipped = new Set([...ANDROID_OWN_SCREENS, ...options.notCounted, ...options.ignoredApps]);
  const lower = new Set([...skipped].map((app) => app.trim().toLowerCase()));
  const { sessions, front } = visitsIn(
    sorted,
    { fromMs: gap?.toMs ?? state.readUntilMs, front: mayMiss ? null : state.front },
    untilMs,
    options.labels,
    (app) => !lower.has(app.toLowerCase()),
  );
  const prepared = prepareSessions(sessions, {
    denyList: [],
    ignoredApps: [],
    rules: phoneRules(options.rules, options.labels),
  });
  // An app still in front may go on: a short visit of one that follows is judged when it ends.
  const followed = followProjects(
    prepared,
    state.follow ?? EMPTY_FOLLOW_STATE,
    options.follow ?? NO_FOLLOW,
    front === null || options.final === true,
  );
  // Android keeps the events, so the next read starts at the held visit and finds it whole.
  const held = followed.held[0];
  const next = held
    ? { readUntilMs: held.startMs, front: held.continues ? front : null }
    : { readUntilMs: untilMs, front };
  return {
    buckets: bucketsFrom(followed.sessions, timeZone),
    gap,
    state: { ...next, follow: followed.state },
  };
}
