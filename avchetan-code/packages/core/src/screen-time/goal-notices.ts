import { type ClientStore, defineSetting, type ScreenTimeAdd } from '@avchetan/db/sqlite';
import { type LocalDate, localDateSchema } from '@avchetan/shared';
import { z } from 'zod';
import { durationText } from '../normalize/day-summary';
import { screenDurationText } from './duration';
import { type ScreenGoalProgress, screenGoalProgress } from './goals';

/**
 * The goals this device already told about, and on which day (ADR-0042). Each device keeps its
 * own: one you use tells you, once a day per goal.
 */
export const GOALS_NOTIFIED_SETTING = defineSetting(
  'screen.goals_notified',
  z.record(z.string(), localDateSchema),
  {},
);

/** *YouTube: 34 min today, over your 30 min*; with the app lock on it names nothing. */
export function goalNoticeText(progress: ScreenGoalProgress, hideNames: boolean): string {
  const passed = progress.state === 'passed';
  if (hideNames) return `A screen time goal was ${passed ? 'passed' : 'reached'}`;
  const today = `${progress.name}: ${screenDurationText(progress.activeSec)} today`;
  return passed
    ? `${today}, over your ${durationText(progress.goal.minutes)}`
    : `${today}, goal reached`;
}

/**
 * What to notify about after this device recorded `added`: each goal with its notification on that
 * is now passed or reached on `today`, that some of the new time counts toward, and that this
 * device hasn't told about today. They are marked as told in the same transaction, before they are
 * shown, so two checks at once never tell twice.
 */
export async function takeGoalNotices(
  store: ClientStore,
  input: { added: readonly ScreenTimeAdd[]; today: LocalDate; hideNames: boolean },
): Promise<string[]> {
  const { added, today, hideNames } = input;
  if (!added.some((part) => part.loggedDate === today)) return [];
  const goals = (await store.repos.screenGoals.list(store.db)).filter((goal) => goal.notify);
  if (goals.length === 0) return [];
  return store.write(async (tx) => {
    const buckets = await store.repos.screenTime.listBuckets(tx, today, today);
    const projects = await store.repos.projects.listActive(tx);
    const told = await GOALS_NOTIFIED_SETTING.load(tx);
    const mine = new Set(
      screenGoalProgress(today, goals, added, projects)
        .filter((each) => each.activeSec > 0)
        .map((each) => each.goal.id),
    );
    const due = screenGoalProgress(today, goals, buckets, projects).filter(
      ({ goal, state }) =>
        (state === 'passed' || state === 'reached') && mine.has(goal.id) && told[goal.id] !== today,
    );
    if (due.length === 0) return [];
    // Other days' marks are done with.
    const kept = Object.entries(told).filter(([, day]) => day === today);
    const marks = [...kept, ...due.map(({ goal }) => [goal.id, today] as const)];
    await GOALS_NOTIFIED_SETTING.save(tx, Object.fromEntries(marks), store.clock.now());
    return [...new Set(due.map((each) => goalNoticeText(each, hideNames)))];
  });
}
