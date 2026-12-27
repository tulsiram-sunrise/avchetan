import { type ClientStore, defineSetting, defineSettingGroup } from '@avchetan/db/sqlite';
import {
  addDays,
  isValidLocalTime,
  type LocalDate,
  localDate,
  type TimeZone,
  type UtcInstant,
  type Weekday,
  weekdayOf,
} from '@avchetan/shared';
import { z } from 'zod';
import { instantAt } from '../routines/checklist';
import { BROWSER_LINKED_SETTING } from './browser-suggestions';
import { DEFAULT_FOLLOW_APPS, FOLLOW_MINUTE_CHOICES, type FollowMinutes } from './follow';
import { SITE_TIME_SETTING } from './site-time';

/**
 * Screen time's settings on this PC (docs/product/screen-time.md §1): device settings, never
 * synced. Off until the person turns it on.
 */

export const SCREEN_WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const satisfies readonly Weekday[];

const localTimeSchema = z.string().refine(isValidLocalTime, 'Expected HH:MM');

export const screenScheduleSchema = z.object({
  /** `always`, or only `hours`: the days below, from `start` to `end` (past midnight allowed). */
  mode: z.enum(['always', 'hours']),
  days: z.array(z.enum(SCREEN_WEEKDAYS)),
  start: localTimeSchema,
  end: localTimeSchema,
});
export type ScreenSchedule = z.infer<typeof screenScheduleSchema>;

export const IDLE_CUTOFF_CHOICES = [1, 3, 5, 10] as const;
export const SAVE_EVERY_MIN = { min: 1, max: 60, fallback: 15 } as const;
export const FOCUS_MIN = { min: 10, max: 120, fallback: 25 } as const;

/** Calls and videos: they count without input while in front. Editable. */
export const DEFAULT_WATCH_APPS = [
  'Zoom.exe',
  'ms-teams.exe',
  'Teams.exe',
  'vlc.exe',
  'Microsoft.Media.Player.exe',
];

export type ScreenTimeSettings = {
  enabled: boolean;
  schedule: ScreenSchedule;
  idleCutoffMin: (typeof IDLE_CUTOFF_CHOICES)[number];
  watchApps: string[];
  focusMin: number;
  saveEveryMin: number;
  /** *Never keep names for these apps* (file names): their hours keep no context name (ADR-0039). */
  neverNameApps: string[];
  /** Apps that follow your project (screen-time-projects.md §4), and how long a visit may last. */
  followApps: string[];
  followMin: FollowMinutes;
  /** *Suggest projects for browser time* (screen-time-goals.md §3). */
  suggestSites: boolean;
  /** The offer after updating was answered (Turn on or Not now). */
  offered: boolean;
};

export const DEFAULT_SCREEN_TIME_SETTINGS: ScreenTimeSettings = {
  enabled: false,
  schedule: {
    mode: 'always',
    days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    start: '09:00',
    end: '19:00',
  },
  idleCutoffMin: 3,
  watchApps: DEFAULT_WATCH_APPS,
  focusMin: FOCUS_MIN.fallback,
  saveEveryMin: SAVE_EVERY_MIN.fallback,
  neverNameApps: [],
  followApps: [...DEFAULT_FOLLOW_APPS],
  followMin: 10,
  suggestSites: true,
  offered: false,
};

const D = DEFAULT_SCREEN_TIME_SETTINGS;
const minutes = (range: { min: number; max: number }) => z.int().min(range.min).max(range.max);

/** One setting per field, so one bad value doesn't reset the rest. */
export const SCREEN_TIME_SETTINGS = defineSettingGroup<ScreenTimeSettings>({
  enabled: defineSetting('screen.enabled', z.boolean(), D.enabled),
  schedule: defineSetting('screen.schedule', screenScheduleSchema, D.schedule),
  idleCutoffMin: defineSetting(
    'screen.idle_cutoff_min',
    z.union(IDLE_CUTOFF_CHOICES.map((choice) => z.literal(choice))),
    D.idleCutoffMin,
  ),
  watchApps: defineSetting('screen.watch_apps', z.array(z.string().min(1)), D.watchApps),
  focusMin: defineSetting('screen.focus_min', minutes(FOCUS_MIN), D.focusMin),
  saveEveryMin: defineSetting('screen.save_every_min', minutes(SAVE_EVERY_MIN), D.saveEveryMin),
  neverNameApps: defineSetting(
    'screen.never_name_apps',
    z.array(z.string().min(1)),
    D.neverNameApps,
  ),
  followApps: defineSetting('screen.follow_apps', z.array(z.string().min(1)), D.followApps),
  followMin: defineSetting(
    'screen.follow_min',
    z.union(FOLLOW_MINUTE_CHOICES.map((choice) => z.literal(choice))),
    D.followMin,
  ),
  suggestSites: defineSetting('screen.suggest_sites', z.boolean(), D.suggestSites),
  offered: defineSetting('screen.offered', z.boolean(), D.offered),
});

export function loadScreenTimeSettings(store: ClientStore): Promise<ScreenTimeSettings> {
  return SCREEN_TIME_SETTINGS.load(store.db);
}

/** Turning screen time or the browser suggestions off also deletes the minutes per work site. */
export async function saveScreenTimeSettings(
  store: ClientStore,
  changes: Partial<ScreenTimeSettings>,
): Promise<void> {
  await store.write(async (tx) => {
    const now = store.clock.now();
    await SCREEN_TIME_SETTINGS.save(tx, changes, now);
    if (changes.enabled !== false && changes.suggestSites !== false) return;
    await SITE_TIME_SETTING.save(tx, [], now);
    await BROWSER_LINKED_SETTING.save(tx, null, now);
  });
}

/** The days of recording hours sent ahead; the dock sends them again each midnight. */
export const RECORDING_DAYS_AHEAD = 8;

export type RecordingWindow = { startMs: number; endMs: number };

/**
 * The schedule as UTC ranges from yesterday (an evening that runs past midnight) to a week
 * ahead, worked out in the app's time zone, so the collector needs no time zones. `null` records
 * always. Hours that end at or before they start run past midnight (22:00–06:00).
 */
export function recordingWindows(
  schedule: ScreenSchedule,
  now: UtcInstant,
  timeZone: TimeZone,
): RecordingWindow[] | null {
  if (schedule.mode === 'always') return null;
  const today: LocalDate = localDate(now, timeZone);
  const windows: RecordingWindow[] = [];
  for (let offset = -1; offset < RECORDING_DAYS_AHEAD; offset += 1) {
    const day = addDays(today, offset);
    if (!schedule.days.includes(weekdayOf(day))) continue;
    const endDay = schedule.end <= schedule.start ? addDays(day, 1) : day;
    const startMs = Date.parse(instantAt(day, schedule.start, timeZone));
    const endMs = Date.parse(instantAt(endDay, schedule.end, timeZone));
    if (endMs > startMs) windows.push({ startMs, endMs });
  }
  return windows;
}

/** What `screen_configure` takes (src-tauri/src/screen_time/ `ScreenConfig`). */
export type CollectorConfig = {
  enabled: boolean;
  recordingWindows: RecordingWindow[] | null;
  pausedUntilMs: number | null;
  idleCutoffSec: number;
  watchApps: string[];
};

/** `pausedUntil` is window context's pause (one pause for both): a UTC ISO time, or ''. */
export function collectorConfig(
  settings: ScreenTimeSettings,
  pausedUntil: string,
  now: UtcInstant,
  timeZone: TimeZone,
): CollectorConfig {
  const pausedMs = pausedUntil ? Date.parse(pausedUntil) : Number.NaN;
  return {
    enabled: settings.enabled,
    recordingWindows: recordingWindows(settings.schedule, now, timeZone),
    pausedUntilMs: Number.isFinite(pausedMs) && pausedMs > Date.parse(now) ? pausedMs : null,
    idleCutoffSec: settings.idleCutoffMin * 60,
    watchApps: [...new Set(settings.watchApps.map((app) => app.trim()).filter(Boolean))].slice(
      0,
      200,
    ),
  };
}
