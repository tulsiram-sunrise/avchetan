import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { displayAppName } from '../context/window-context';
import type { ScreenAppTime } from './day';
import { screenDurationText } from './day';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from './hours';
import { appKey } from './sessions';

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

const minutes = (seconds: number) => Math.round(seconds / 60);

/** The longest focus block's subject a model may read: the project, or the app only on this PC. */
function longestFor(totals: ScreenTotals, apps: boolean): string | null {
  return totals.focus.longestProject ?? (apps ? totals.focus.longestApp : null);
}

/**
 * One line of facts: *5 h 10 min on screen; Engineering 2 h 10 min, No project 3 h; 2 focus
 * blocks (longest 1 h 35 min, Engineering); 40 min after 23:00*. App names only with `apps`.
 * Null when the period has no screen time.
 */
export function screenFactsText(totals: ScreenTotals, options: { apps: boolean }): string | null {
  if (!hasScreenTime(totals)) return null;
  const parts = [`${screenDurationText(totals.totalSec)} on screen`];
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
        .map(
          (app) => `${displayAppName(app.app, app.appName)} ${screenDurationText(app.activeSec)}`,
        )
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
    byProject: totals.projects.map((project) => ({
      project: project.name,
      min: minutes(project.activeSec),
    })),
    ...(options.apps
      ? {
          byApp: totals.apps.slice(0, 10).map((app) => ({
            app: displayAppName(app.app, app.appName),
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
    note: 'Counted by the app from screen time on the PC, not written by the person.',
  };
}

/** What a screen-time question asks about. */
export type ScreenQuestion =
  | { kind: 'total' }
  | { kind: 'app'; app: string; name: string }
  | { kind: 'project'; projectId: string; name: string };

/** "screen time", "on screen", "on my PC". */
const SCREEN_WORDS =
  /\bscreen[\s-]?time\b|\bon (?:the |my )?screen\b|\bon (?:the |my )?(?:pc|computer|laptop)\b/;
/** "how long", "how much time": asks a duration. */
const DURATION_WORDS = /\bhow (?:long|much time)\b/;

const words = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Whether `name`'s words appear together in `text`'s words. */
function names(text: string, name: string): boolean {
  const wanted = words(name.toLowerCase());
  if (wanted.length === 0 || wanted.join('').length < 3) return false;
  const have = words(text);
  return have.some((_, start) => wanted.every((word, offset) => have[start + offset] === word));
}

/**
 * A question about screen time: *How much screen time today?*, *How long was I in VS Code this
 * week?*, *How long on Engineering last week?*. A project counts only with the duration words
 * and no other topic (`otherTopic`: "how long did I work…" is about logged work).
 */
export function screenQuestionOf(
  question: string,
  known: {
    apps: readonly { app: string; appName: string }[];
    projects: readonly { id: string; name: string }[];
    otherTopic: boolean;
  },
): ScreenQuestion | null {
  const text = question.toLowerCase();
  const screen = SCREEN_WORDS.test(text);
  const duration = DURATION_WORDS.test(text);
  if (duration || screen) {
    for (const app of known.apps) {
      // By the name it shows, not its file: "Code.exe" would catch every "code review".
      const name = displayAppName(app.app, app.appName);
      if (names(text, name)) return { kind: 'app', app: app.app, name };
    }
  }
  if ((duration && !known.otherTopic) || screen) {
    const project = known.projects.find((row) => names(text, row.name));
    if (project) return { kind: 'project', projectId: project.id, name: project.name };
  }
  return screen ? { kind: 'total' } : null;
}

/** Words that only make it a question, so code's answer is the whole answer. */
const ASKING_WORDS = new Set(
  'how much many long time what whats was were is are did do does have has had i ive im me my the total so far till until now tell show in on at of spend spent spending use used using screen pc computer laptop front sat sit kitna kitni maine mera meri'.split(
    ' ',
  ),
);

/** Whether a screen question asks only the number, so code answers it with no model. */
export function isPlainScreenQuestion(
  question: string,
  asked: ScreenQuestion,
  periodWords: RegExp,
): boolean {
  let text = question.toLowerCase().replace(periodWords, ' ').replace(SCREEN_WORDS, ' ');
  if (asked.kind !== 'total') {
    for (const word of words(asked.name.toLowerCase())) text = text.replace(word, ' ');
  }
  return words(text.replace(/['’]/g, '')).every((word) => ASKING_WORDS.has(word));
}

/** Code's answer to a screen-time question: the period, then the numbers. */
export function screenAnswer(
  asked: ScreenQuestion,
  period: { label: string; from: LocalDate; to: LocalDate },
  totals: ScreenTotals,
): string {
  const range = period.from === period.to ? period.from : `${period.from} to ${period.to}`;
  const when = `${period.label} (${range})`;
  if (asked.kind === 'app') {
    const app = totals.apps.find((row) => appKey(row.app) === appKey(asked.app));
    return app
      ? `${asked.name}, ${when}: ${screenDurationText(app.activeSec)} on screen.`
      : `${asked.name}, ${when}: no screen time recorded.`;
  }
  if (asked.kind === 'project') {
    const project = totals.projects.find((row) => row.projectId === asked.projectId);
    return project
      ? `${asked.name}, ${when}: ${screenDurationText(project.activeSec)} on screen.`
      : `${asked.name}, ${when}: no screen time recorded.`;
  }
  if (!hasScreenTime(totals)) return `Screen time, ${when}: nothing recorded.`;
  const lines = [`Screen time, ${when}: ${screenDurationText(totals.totalSec)} on screen.`];
  if (totals.projects.length > 0) {
    lines.push(
      `By project: ${totals.projects
        .map((project) => `${project.name} ${screenDurationText(project.activeSec)}`)
        .join(', ')}.`,
    );
  }
  if (totals.apps.length > 0) {
    lines.push(
      `Most used: ${totals.apps
        .slice(0, 3)
        .map(
          (app) => `${displayAppName(app.app, app.appName)} ${screenDurationText(app.activeSec)}`,
        )
        .join(', ')}.`,
    );
  }
  const { focus } = totals;
  if (focus.count > 0) {
    lines.push(
      `${focus.count} ${focus.count === 1 ? 'focus block' : 'focus blocks'}, the longest ${screenDurationText(focus.longestSec)}.`,
    );
  }
  if (totals.lateSec > 0) lines.push(`${screenDurationText(totals.lateSec)} after 23:00.`);
  return lines.join(' ');
}

/** Apps with screen time from `from` to `to`, most used first, for spotting one in a question. */
export async function knownScreenApps(
  store: ClientStore,
  from: LocalDate,
  to: LocalDate,
): Promise<ScreenAppTime[]> {
  const buckets = await store.repos.screenTime.listBuckets(store.db, from, to);
  const apps = new Map<string, ScreenAppTime>();
  for (const bucket of buckets) {
    const key = appKey(bucket.app);
    const app = apps.get(key) ?? { app: bucket.app, appName: bucket.appName, activeSec: 0 };
    app.activeSec += bucket.activeSec;
    apps.set(key, app);
  }
  return [...apps.values()].sort(byTime);
}
