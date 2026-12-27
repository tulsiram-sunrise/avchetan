import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { displayAppName } from '../context/window-context';
import type { ScreenAppTime } from './day';
import { screenDurationText } from './duration';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from './hours';
import { isPhoneApp } from './phone-apps';
import { appKey } from './sessions';
import { addToSplit, type DeviceSplit, onScreenText } from './split';

/**
 * Screen time for the brief, the weekly review and Ask (docs/product/screen-time.md#6-in-the-
 * brief-the-weekly-review-and-ask). Totals, projects and focus blocks may go to any model; app
 * names only to a model on this PC: every text here takes `apps` to say which.
 */

/** A period's screen time from every device. */
export type ScreenTotals = {
  from: LocalDate;
  to: LocalDate;
  totalSec: number;
  /** The same total, the PCs' and the phone's part. */
  devices: DeviceSplit;
  /** Projects by time, most first, then *No project*. */
  projects: { projectId: string | null; name: string; activeSec: number }[];
  /** Apps by time, most first. */
  apps: ScreenAppTime[];
  focus: {
    count: number;
    longestSec: number;
    /** The longest block's project name, or its app when it has none. */
    longestProject: string | null;
    longestApp: string | null;
  };
  /** Each night with a minute or more after 23:00 (until 04:00 the next morning). */
  lateNights: { night: LocalDate; activeSec: number }[];
  lateSec: number;
};

const MIN_LATE_SEC = 60;
const MAX_APPS_SHOWN = 5;

function byTime<T extends { activeSec: number }>(a: T, b: T) {
  return b.activeSec - a.activeSec;
}

/** Adds up every device's screen time from `from` to `to` (local dates, both included). */
export async function screenTotals(
  store: ClientStore,
  from: LocalDate,
  to: LocalDate,
): Promise<ScreenTotals> {
  const { screenTime, projects: projectRepo } = store.repos;
  const [buckets, blocks, active] = await Promise.all([
    screenTime.listBuckets(store.db, from, addDays(to, 1)),
    screenTime.listFocusBlocks(store.db, from, to),
    projectRepo.listActive(store.db),
  ]);
  const names = new Map(active.map((project) => [project.id, project.name]));
  const nameOf = async (id: string | null) => {
    if (id === null) return 'No project';
    const known = names.get(id) ?? (await projectRepo.getById(store.db, id))?.name;
    return known ?? 'Archived project';
  };

  const projects = new Map<string | null, number>();
  const apps = new Map<string, ScreenAppTime>();
  const late = new Map<LocalDate, number>();
  const devices: DeviceSplit = { pcSec: 0, phoneSec: 0 };
  let totalSec = 0;
  for (const bucket of buckets) {
    const night = (
      bucket.hour < NIGHT_ENDS_HOUR ? addDays(bucket.loggedDate, -1) : bucket.loggedDate
    ) as LocalDate;
    if (
      (bucket.hour >= LATE_FROM_HOUR || bucket.hour < NIGHT_ENDS_HOUR) &&
      night >= from &&
      night <= to
    ) {
      late.set(night, (late.get(night) ?? 0) + bucket.activeSec);
    }
    if (bucket.loggedDate > to) continue;
    totalSec += bucket.activeSec;
    addToSplit(devices, bucket);
    projects.set(bucket.projectId, (projects.get(bucket.projectId) ?? 0) + bucket.activeSec);
    const key = appKey(bucket.app);
    const app = apps.get(key) ?? { app: bucket.app, appName: bucket.appName, activeSec: 0 };
    app.activeSec += bucket.activeSec;
    apps.set(key, app);
  }

  const named = await Promise.all(
    [...projects.entries()].map(async ([projectId, activeSec]) => ({
      projectId,
      name: await nameOf(projectId),
      activeSec,
    })),
  );
  const longest = blocks.reduce<(typeof blocks)[number] | null>(
    (best, block) => (best === null || block.activeSec > best.activeSec ? block : best),
    null,
  );
  const lateNights = [...late.entries()]
    .filter(([, activeSec]) => activeSec >= MIN_LATE_SEC)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([night, activeSec]) => ({ night, activeSec }));
  return {
    from,
    to,
    totalSec,
    devices,
    projects: named.sort((a, b) =>
      a.projectId === null ? 1 : b.projectId === null ? -1 : byTime(a, b),
    ),
    apps: [...apps.values()].sort(byTime),
    focus: {
      count: blocks.length,
      longestSec: longest?.activeSec ?? 0,
      longestProject: longest?.projectId ? await nameOf(longest.projectId) : null,
      longestApp: longest?.app ? displayAppName(longest.app, longest.app) : null,
    },
    lateNights,
    lateSec: lateNights.reduce((sum, night) => sum + night.activeSec, 0),
  };
}

export const hasScreenTime = (totals: ScreenTotals) =>
  totals.totalSec > 0 || totals.focus.count > 0;

/** An app's name, saying when it is the phone's: *Slack (phone)*. */
export const screenAppLabel = (app: ScreenAppTime) =>
  `${displayAppName(app.app, app.appName)}${isPhoneApp(app.app) ? ' (phone)' : ''}`;

const minutes = (seconds: number) => Math.round(seconds / 60);

/** The longest focus block's subject a model may read: the project, or the app only on this PC. */
function longestFor(totals: ScreenTotals, apps: boolean): string | null {
  return totals.focus.longestProject ?? (apps ? totals.focus.longestApp : null);
}

/**
 * One line of facts: *5 h 10 min on screen; Engineering 2 h 10 min, No project 3 h; 2 focus
 * blocks (longest 1 h 35 min, Engineering); 40 min after 23:00*. With the phone's time too it
 * starts *6 h 10 min on screens: PC 4 h 40 min, phone 1 h 30 min*. App names only with `apps`.
 * Null when the period has no screen time.
 */
export function screenFactsText(totals: ScreenTotals, options: { apps: boolean }): string | null {
  if (!hasScreenTime(totals)) return null;
  const parts = [onScreenText(totals.totalSec, totals.devices)];
  if (totals.projects.length > 0) {
    parts.push(
      totals.projects
        .map((project) => `${project.name} ${screenDurationText(project.activeSec)}`)
        .join(', '),
    );
  }
  if (options.apps && totals.apps.length > 0) {
    parts.push(
      `apps: ${totals.apps
        .slice(0, MAX_APPS_SHOWN)
        .map((app) => `${screenAppLabel(app)} ${screenDurationText(app.activeSec)}`)
        .join(', ')}`,
    );
  }
  const { focus } = totals;
  if (focus.count > 0) {
    const subject = longestFor(totals, options.apps);
    parts.push(
      `${focus.count} ${focus.count === 1 ? 'focus block' : 'focus blocks'} (longest ${screenDurationText(focus.longestSec)}${subject ? `, ${subject}` : ''})`,
    );
  }
  if (totals.lateSec > 0) parts.push(`${screenDurationText(totals.lateSec)} after 23:00`);
  return parts.join('; ');
}

/** The `screen_time` tool's answer: minutes, never seconds; app names only with `apps`. */
export function screenToolOutput(totals: ScreenTotals, options: { apps: boolean }) {
  return {
    from: totals.from,
    to: totals.to,
    totalMin: minutes(totals.totalSec),
    pcMin: minutes(totals.devices.pcSec),
    phoneMin: minutes(totals.devices.phoneSec),
    byProject: totals.projects.map((project) => ({
      project: project.name,
      min: minutes(project.activeSec),
    })),
    ...(options.apps
      ? {
          byApp: totals.apps.slice(0, 10).map((app) => ({
            app: screenAppLabel(app),
            min: minutes(app.activeSec),
          })),
        }
      : {}),
    focusBlocks: {
      count: totals.focus.count,
      longestMin: minutes(totals.focus.longestSec),
      longestFor: longestFor(totals, options.apps),
    },
    lateNights: totals.lateNights.map((night) => ({
      night: night.night,
      minAfter23: minutes(night.activeSec),
    })),
    note: 'Counted by the app from screen time on the PC and the phone, not written by the person.',
  };
}
