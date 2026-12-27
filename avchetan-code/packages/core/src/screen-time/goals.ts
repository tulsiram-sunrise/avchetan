import {
  SCREEN_GOAL_DEVICES,
  SCREEN_GOAL_DIRECTIONS,
  type ScreenGoalDevices,
  type ScreenGoalDirection,
} from '@avchetan/db';
import type { ScreenBucket, ScreenGoal } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import { displayAppName } from '../context/window-context';
import { appRuleCovers, isPhoneApp } from './phone-apps';

/**
 * How far a day is with each goal (ADR-0042, docs/product/screen-time-goals.md §1), worked out
 * from the day's buckets for the card, the widget and the notification. Never stored.
 */

/** What a total goal counts, as both apps name it. */
export const GOAL_DEVICE_LABELS: Record<ScreenGoalDevices, string> = {
  all: 'All screens',
  pc: 'The PC',
  phone: 'The phone',
};

/**
 * - `within`: an at-most goal's time isn't over its minutes; exactly on them still is within.
 * - `passed`: it is over.
 * - `under_way`: an at-least goal isn't reached yet. Never *missed*: goals count on weekends too.
 * - `reached`: it is.
 */
export type ScreenGoalState = 'within' | 'passed' | 'under_way' | 'reached';

export type ScreenGoalProgress = {
  goal: ScreenGoal;
  /** The app's or project's name, or whose total it is. */
  name: string;
  devices: ScreenGoalDevices;
  direction: ScreenGoalDirection;
  activeSec: number;
  targetSec: number;
  state: ScreenGoalState;
};

type Counted = Pick<ScreenBucket, 'loggedDate' | 'app' | 'appName' | 'projectId' | 'activeSec'>;
type Subject = { name: string; counts: (bucket: Counted) => boolean };

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T =>
  (values as readonly string[]).includes(value);

/** What the goal counts; null when it can't be shown here. */
function subjectOf(goal: ScreenGoal, projects: ReadonlyMap<string, string>): Subject | null {
  // Text here: a newer device may have sent a subject this version doesn't know (ADR-0032).
  switch (goal.subject as string) {
    case 'app': {
      const { app, appName } = goal;
      if (!app) return null;
      const rule = { appPattern: app, titlePattern: null };
      return {
        name: displayAppName(app, appName ?? app),
        counts: (bucket) => appRuleCovers(rule, bucket.app, bucket.appName),
      };
    }
    case 'project': {
      // An archived or deleted project hides its goals; they come back with it.
      const name = goal.projectId ? projects.get(goal.projectId) : undefined;
      if (name === undefined) return null;
      return { name, counts: (bucket) => bucket.projectId === goal.projectId };
    }
    case 'total':
      return {
        name: GOAL_DEVICE_LABELS[goal.devices],
        counts: (bucket) =>
          goal.devices === 'all' || isPhoneApp(bucket.app) === (goal.devices === 'phone'),
      };
    default:
      return null;
  }
}

function stateOf(direction: ScreenGoalDirection, activeSec: number, targetSec: number) {
  if (direction === 'at_most') return activeSec > targetSec ? 'passed' : 'within';
  return activeSec >= targetSec ? 'reached' : 'under_way';
}

/**
 * Each goal's progress on `day`, in the goals' order. `buckets` may hold other days' too, which
 * don't count. `projects` are the active ones. A goal of a kind this version doesn't know is
 * left out.
 */
export function screenGoalProgress(
  day: LocalDate,
  goals: readonly ScreenGoal[],
  buckets: readonly Counted[],
  projects: readonly { id: string; name: string }[],
): ScreenGoalProgress[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const today = buckets.filter((bucket) => bucket.loggedDate === day);
  return goals.flatMap((goal) => {
    const { devices, direction } = goal;
    const subject = subjectOf(goal, names);
    if (
      !subject ||
      !isOneOf(SCREEN_GOAL_DEVICES, devices) ||
      !isOneOf(SCREEN_GOAL_DIRECTIONS, direction)
    ) {
      return [];
    }
    const activeSec = today
      .filter(subject.counts)
      .reduce((sum, bucket) => sum + bucket.activeSec, 0);
    const targetSec = goal.minutes * 60;
    const state = stateOf(direction, activeSec, targetSec);
    return [{ goal, name: subject.name, devices, direction, activeSec, targetSec, state }];
  });
}
