import { appMatches } from '../context/rules';
import { BROWSER_APPS } from '../context/window-context';
import { appKey, type PreparedSession } from './sessions';

/**
 * Apps that follow your project (docs/product/screen-time-projects.md §4): a short visit to a
 * browser, a terminal, Explorer, Notepad, Teams or Slack that names no project (no rule, no word)
 * counts for the project you were on just before; a longer one stays *No project*, so an hour of
 * video after coding isn't counted as work. A visit is judged when it ends; one still going at a
 * save is held back (the collector keeps it until it is acknowledged) and judged at a later save.
 */

/** Editable in Settings → Screen time; file names, `*` and `?` allowed. */
export const DEFAULT_FOLLOW_APPS: readonly string[] = [
  ...BROWSER_APPS,
  'WindowsTerminal.exe',
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'explorer.exe',
  'notepad.exe',
  'ms-teams.exe',
  'Teams.exe',
  'slack.exe',
];

/** Minutes a visit may last and still follow; 0 turns it off. */
export const FOLLOW_MINUTE_CHOICES = [0, 5, 10, 15, 30] as const;
export type FollowMinutes = (typeof FOLLOW_MINUTE_CHOICES)[number];

export type FollowOptions = {
  apps: readonly string[];
  maxMs: number;
  /**
   * The phone's: a visit further than this from the one before it has nothing "just before" to
   * follow. The phone's day is short visits hours apart; the PC's collector has no such holes.
   */
  gapMs?: number;
};

/** What one save hands the next: the project you were on, and the visit that was going on. */
export type FollowState = {
  previousProject: string | null;
  /** The last written visit, which the next save's first session may continue. */
  visit: { app: string; followed: boolean } | null;
  /** When that visit ended; kept only with `gapMs`. */
  endMs?: number;
};

export const EMPTY_FOLLOW_STATE: FollowState = { previousProject: null, visit: null };

export type FollowResult = {
  /** Sessions to write now, with the project a short visit borrowed. */
  sessions: PreparedSession[];
  /** Sessions of a visit still going, held for a later save (the collector keeps them). */
  held: PreparedSession[];
  state: FollowState;
};

const isFollowApp = (app: string, apps: readonly string[]) =>
  apps.some((pattern) => appMatches(pattern, app));

/** Runs of one app: a session that continues the one before (same app) joins its visit. */
function visitsOf(sessions: readonly PreparedSession[]): PreparedSession[][] {
  const visits: PreparedSession[][] = [];
  for (const session of sessions) {
    const last = visits.at(-1);
    const previous = last?.at(-1);
    if (last && previous && session.continues && appKey(previous.app) === appKey(session.app)) {
      last.push(session);
    } else {
      visits.push([session]);
    }
  }
  return visits;
}

const stateOf = (
  previousProject: string | null,
  visit: FollowState['visit'],
  endMs?: number,
): FollowState => ({ previousProject, visit, ...(endMs === undefined ? {} : { endMs }) });

const lengthOf = (visit: readonly PreparedSession[]) =>
  visit.reduce((sum, session) => sum + (session.endMs - session.startMs), 0);

/** Whether the visit before ended too long ago to be "just before" (the phone's `gapMs`). */
const afterLongBreak = (first: PreparedSession, endMs?: number, gapMs?: number) =>
  gapMs !== undefined && endMs !== undefined && first.startMs - endMs > gapMs;

/**
 * Gives short follow-app visits the project before them. `final` is a save at the end of a
 * stretch (lock, sleep, quit, pause, a settings change): the last visit has ended, so nothing is
 * held. Sessions come oldest first, as prepareSessions returns them.
 */
export function followProjects(
  sessions: readonly PreparedSession[],
  state: FollowState,
  options: FollowOptions,
  final: boolean,
): FollowResult {
  const out: PreparedSession[] = [];
  let previousProject = state.previousProject;
  let lastVisit = state.visit;
  let endMs = state.endMs;
  const stateNow = () => stateOf(previousProject, lastVisit, endMs);
  const visits = visitsOf(sessions);

  for (const [index, visit] of visits.entries()) {
    const first = visit[0] as PreparedSession;
    const app = appKey(first.app);
    if (afterLongBreak(first, endMs, options.gapMs)) previousProject = null;
    const follows = options.maxMs > 0 && isFollowApp(first.app, options.apps);
    // The continuation of a visit written at an earlier save: it was already judged long.
    const continuesWritten =
      index === 0 && first.continues && lastVisit?.app === app && lastVisit.followed;
    const isLast = index === visits.length - 1;
    const length = lengthOf(visit);

    if (follows && !continuesWritten && length <= options.maxMs && isLast && !final) {
      // Still going and still short: judged at a later save.
      return { sessions: out, held: visit, state: stateNow() };
    }
    const borrowed = follows && !continuesWritten && length <= options.maxMs;
    // A window that names its own project keeps it; the others borrow the one before the visit.
    const resolved = borrowed
      ? visit.map((session) =>
          session.projectId === null ? { ...session, projectId: previousProject } : session,
        )
      : visit;
    out.push(...resolved);
    previousProject = (resolved.at(-1) as PreparedSession).projectId;
    lastVisit = { app, followed: follows };
    if (options.gapMs !== undefined) endMs = (visit.at(-1) as PreparedSession).endMs;
  }
  return { sessions: out, held: [], state: stateNow() };
}
