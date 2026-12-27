import type { ClientStore } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import { displayAppName } from '../context/window-context';
import type { ScreenAppTime } from './day';
import { screenDurationText } from './duration';
import { hasScreenTime, type ScreenTotals, screenAppLabel } from './facts';
import { appKey } from './sessions';
import { addToSplit, type DeviceSplit, onScreenText } from './split';

/** Questions about screen time that code answers itself, with no model (Ask, screen-time.md §6). */

/** What a screen-time question asks about. */
export type ScreenQuestion =
  | { kind: 'total' }
  | { kind: 'app'; app: string; name: string }
  | { kind: 'project'; projectId: string; name: string };

/** "screen time", "on screen", "on my PC", "on my phone" (not "on my phone call"). */
const SCREEN_WORDS =
  /\bscreen[\s-]?time\b|\bon (?:the |my )?screen\b|\bon (?:the |my )?(?:pc|computer|laptop|phone(?! call| number))\b/;
/** "how long", "how much time": asks a duration. */
const DURATION_WORDS = /\bhow (?:long|much time)\b/;

const byTime = (a: ScreenAppTime, b: ScreenAppTime) => b.activeSec - a.activeSec;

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
  'how much many long time what whats was were is are did do does have has had i ive im me my the total so far till until now tell show in on at of spend spent spending use used using screen pc phone computer laptop front sat sit kitna kitni maine mera meri'.split(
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

/** The time of the PC's and the phone's app of one name, which are one answer. */
function appTime(asked: { app: string; name: string }, apps: ScreenTotals['apps']): DeviceSplit {
  const devices: DeviceSplit = { pcSec: 0, phoneSec: 0 };
  for (const row of apps) {
    const same =
      appKey(row.app) === appKey(asked.app) ||
      displayAppName(row.app, row.appName).toLowerCase() === asked.name.toLowerCase();
    if (same) addToSplit(devices, row);
  }
  return devices;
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
    const devices = appTime(asked, totals.apps);
    const activeSec = devices.pcSec + devices.phoneSec;
    return activeSec > 0
      ? `${asked.name}, ${when}: ${onScreenText(activeSec, devices)}.`
      : `${asked.name}, ${when}: no screen time recorded.`;
  }
  if (asked.kind === 'project') {
    const project = totals.projects.find((row) => row.projectId === asked.projectId);
    return project
      ? `${asked.name}, ${when}: ${screenDurationText(project.activeSec)} on screen.`
      : `${asked.name}, ${when}: no screen time recorded.`;
  }
  if (!hasScreenTime(totals)) return `Screen time, ${when}: nothing recorded.`;
  const lines = [`Screen time, ${when}: ${onScreenText(totals.totalSec, totals.devices)}.`];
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
        .map((app) => `${screenAppLabel(app)} ${screenDurationText(app.activeSec)}`)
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
