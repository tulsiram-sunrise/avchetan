import { type FocusBlock, isHourRow, latePartsOf, type ScreenTimeRow } from '@avchetan/db/sqlite';
import { addDays, type LocalDate, type TimeZone } from '@avchetan/shared';
import { screenDurationText } from './duration';
import { isPhoneApp } from './phone-apps';
import { appKey } from './sessions';
import { addToSplit, type DeviceSplit, type ScreenHour, screenHours } from './split';

export { screenDurationText };

/** One app's time on a day, all devices together. */
export type ScreenAppTime = { app: string; appName: string; activeSec: number };

/** A folder, solution or design file an app's time was on (ADR-0039). */
export type ScreenNameTime = { name: string; activeSec: number };

/** An app on the card, with its names, most first (time without a name isn't listed). */
export type ScreenCardApp = ScreenAppTime & {
  names: ScreenNameTime[];
  /** The phone's app; the card lists these under *Phone*, after the PCs'. */
  onPhone: boolean;
};

/** A project's time on a day (`projectId` null is *No project*), with its apps, most first. */
export type ScreenProjectTime = {
  projectId: string | null;
  activeSec: number;
  apps: ScreenCardApp[];
};

export type ScreenFocusBlock = {
  id: string;
  startedAt: string;
  endedAt: string;
  activeSec: number;
  projectId: string | null;
  app: string | null;
  /** Logged as a live activity; a deleted activity counts as not logged, so it can be again. */
  logged: boolean;
};

/** The Screen time card (docs/product/screen-time.md#4-the-screen-time-card). */
export type DayScreenTime = {
  totalSec: number;
  /** The same total, the PCs' and the phone's part. */
  devices: DeviceSplit;
  hours: ScreenHour[];
  /** Some of the day is folded (ADR-0043), so `hours` doesn't have all of it: show no bars. */
  hoursFolded: boolean;
  /** Projects by time, most first, then *No project*. */
  projects: ScreenProjectTime[];
  focusBlocks: ScreenFocusBlock[];
  /** This day's night: from 23:00 to 04:00 the next morning. */
  lateSec: number;
};

function byTime<T extends { activeSec: number }>(a: T, b: T): number {
  return b.activeSec - a.activeSec;
}

/**
 * Adds up a day's buckets from every device. `buckets` may include the next day's: only its
 * time before 04:00 counts, as this day's late time. `loggedActivityIds` are the live activities
 * that blocks were logged as.
 */
export function summarizeScreenDay(
  day: LocalDate,
  buckets: readonly ScreenTimeRow[],
  blocks: readonly FocusBlock[],
  loggedActivityIds: ReadonlySet<string>,
): DayScreenTime {
  const nextDay = addDays(day, 1);
  const projects = new Map<
    string | null,
    { activeSec: number; apps: Map<string, ScreenAppTime & { names: Map<string, ScreenNameTime> }> }
  >();
  const today = buckets.filter((bucket) => bucket.loggedDate === day);
  const devices: DeviceSplit = { pcSec: 0, phoneSec: 0 };
  let totalSec = 0;
  let lateSec = 0;
  for (const bucket of buckets) {
    const late = latePartsOf(bucket);
    if (bucket.loggedDate === nextDay) lateSec += late.morningSec;
    if (bucket.loggedDate !== day) continue;
    lateSec += late.eveningSec;
    totalSec += bucket.activeSec;
    addToSplit(devices, bucket);
    const project = projects.get(bucket.projectId) ?? { activeSec: 0, apps: new Map() };
    projects.set(bucket.projectId, project);
    project.activeSec += bucket.activeSec;
    const key = appKey(bucket.app);
    const app = project.apps.get(key) ?? {
      app: bucket.app,
      appName: bucket.appName,
      activeSec: 0,
      names: new Map<string, ScreenNameTime>(),
    };
    project.apps.set(key, app);
    app.activeSec += bucket.activeSec;
    if (bucket.contextName) {
      const nameKey = bucket.contextName.toLowerCase();
      const name = app.names.get(nameKey) ?? { name: bucket.contextName, activeSec: 0 };
      app.names.set(nameKey, name);
      name.activeSec += bucket.activeSec;
    }
  }
  const ordered = [...projects.entries()]
    .map(([projectId, { activeSec, apps }]) => ({
      projectId,
      activeSec,
      apps: [...apps.values()]
        .map(({ names, ...app }) => ({
          ...app,
          names: [...names.values()].sort(byTime),
          onPhone: isPhoneApp(app.app),
        }))
        .sort((a, b) => Number(a.onPhone) - Number(b.onPhone) || byTime(a, b)),
    }))
    .sort((a, b) => (a.projectId === null ? 1 : b.projectId === null ? -1 : byTime(a, b)));
  return {
    totalSec,
    devices,
    hours: screenHours(today.filter(isHourRow)),
    hoursFolded: !today.every(isHourRow),
    projects: ordered,
    focusBlocks: blocks
      .filter((block) => block.loggedDate === day)
      .map((block) => ({
        id: block.id,
        startedAt: block.startedAt,
        endedAt: block.endedAt,
        activeSec: block.activeSec,
        projectId: block.projectId,
        app: block.app,
        logged: block.activityId !== null && loggedActivityIds.has(block.activityId),
      })),
    lateSec,
  };
}

const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** "09:05" in `timeZone`, always 24-hour: it goes into a saved activity's title. */
export function clockText(instant: string, timeZone: TimeZone): string {
  let format = clockFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    });
    clockFormats.set(timeZone, format);
  }
  return format.format(Date.parse(instant));
}

/** "10:05–11:40", a focus block's times. */
export function focusTimesText(
  block: { startedAt: string; endedAt: string },
  timeZone: TimeZone,
): string {
  return `${clockText(block.startedAt, timeZone)}–${clockText(block.endedAt, timeZone)}`;
}
