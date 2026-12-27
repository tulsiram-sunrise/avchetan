import type { ScreenGoalDevices, ScreenGoalDirection } from '@avchetan/db';
import type { ScreenGoalFields } from '@avchetan/db/sqlite';
import { durationText } from '../normalize/day-summary';
import { screenDurationText } from './duration';
import type { ScreenGoalProgress } from './goals';
import { appKey } from './sessions';

/** Goals as both apps word them and their form reads them (screen-time-goals.md §1). */

export const GOAL_DIRECTION_LABELS: Record<ScreenGoalDirection, string> = {
  at_most: 'At most',
  at_least: 'At least',
};

/** What a goal is about, before it has a direction and minutes. */
export type ScreenGoalAbout =
  | { subject: 'app'; app: string; appName: string }
  | { subject: 'project'; projectId: string }
  | { subject: 'total'; devices: ScreenGoalDevices };

const MAX_GOAL_MIN = 24 * 60;

const wholeNumber = (text: string) => {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return /^\d{1,4}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
};

/** The form's hours and minutes as minutes; null unless they make 1 minute to 24 hours. */
export function goalMinutes(hours: string, minutes: string): number | null {
  const total = wholeNumber(hours) * 60 + wholeNumber(minutes);
  return total >= 1 && total <= MAX_GOAL_MIN ? total : null;
}

/** *At most 30 min a day*. */
export const goalRuleText = ({ goal, direction }: ScreenGoalProgress) =>
  `${GOAL_DIRECTION_LABELS[direction]} ${durationText(goal.minutes)} a day`;

/** *24 of 30 min*, *1 h 10 min of 3 h*, *34 of 30 min, 4 min over*, *3 h 5 min of 3 h, reached*. */
export function goalProgressText({ goal, activeSec, targetSec, state }: ScreenGoalProgress) {
  const active = Math.floor(activeSec / 60);
  const short = active < 60 && goal.minutes < 60;
  const amount = `${short ? active : durationText(active)} of ${durationText(goal.minutes)}`;
  if (state === 'passed') return `${amount}, ${screenDurationText(activeSec - targetSec)} over`;
  return state === 'reached' ? `${amount}, reached` : amount;
}

/** What a stored goal is about. */
export function goalAbout({ goal, devices }: ScreenGoalProgress): ScreenGoalAbout {
  if (goal.app) return { subject: 'app', app: goal.app, appName: goal.appName ?? goal.app };
  if (goal.projectId) return { subject: 'project', projectId: goal.projectId };
  return { subject: 'total', devices };
}

/** A stored goal as the write takes it, to change one of its fields. */
export const goalFields = (progress: ScreenGoalProgress): ScreenGoalFields => ({
  ...goalAbout(progress),
  direction: progress.direction,
  minutes: progress.goal.minutes,
});

const aboutKey = (about: ScreenGoalAbout) =>
  about.subject === 'app'
    ? `app|${appKey(about.app)}`
    : about.subject === 'project'
      ? `project|${about.projectId}`
      : `total|${about.devices}`;

/** The oldest goal about exactly this, for **Change goal** on the card. */
export const goalOn = (goals: readonly ScreenGoalProgress[], about: ScreenGoalAbout) =>
  goals.find((each) => aboutKey(goalAbout(each)) === aboutKey(about));

/** Where a goal shows (its three switches), as both apps' lists of goals name them. */
export const GOAL_SWITCHES = [
  {
    field: 'onCard',
    label: 'On the card',
    about: (name) => `Show the goal for ${name} on the card`,
  },
  {
    field: 'onWidget',
    label: 'On the phone’s widget',
    about: (name) => `Show the goal for ${name} on the phone’s widget`,
  },
  { field: 'notify', label: 'Notify me', about: (name) => `Notify me about the goal for ${name}` },
] as const satisfies readonly {
  field: 'onCard' | 'onWidget' | 'notify';
  label: string;
  about: (name: string) => string;
}[];

export type GoalSwitch = (typeof GOAL_SWITCHES)[number]['field'];
