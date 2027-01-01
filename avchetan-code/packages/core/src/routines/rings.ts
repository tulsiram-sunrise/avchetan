import type { ClientStore } from '@avchetan/db/sqlite';
import { addMs, type LocalDate, type TimeZone, type UtcInstant } from '@avchetan/shared';
import { type PlanStart, planStarts } from '../planner/plan-rings';
import { PC_LATE_LIMIT_MS, planReminders, type ReminderNotice } from './reminders';

/**
 * All a ringing device rings for at a set time: task reminders and the starts of day plans that
 * notify. They share one list, so they share how many Android is handed at once.
 */
export type Ring = {
  /** Stable, so the same ring handed over twice stays one. */
  key: string;
  at: UtcInstant;
  /** After this it isn't worth showing late; null for a task reminder. */
  until: UtcInstant | null;
  title: string;
  body: string;
  /** The plan it opens; null opens Tasks. */
  planDate: LocalDate | null;
};

export const TASK_RING_PREFIX = 'task-reminder-';
export const PLAN_RING_PREFIX = 'plan-item-';

const reminderRing = ({ taskId, at, title, body }: ReminderNotice): Ring => ({
  key: `${TASK_RING_PREFIX}${taskId}`,
  at,
  until: null,
  title,
  body,
  planDate: null,
});

const startRing = ({ itemId, at, until, title, body, planDate }: PlanStart): Ring => ({
  key: `${PLAN_RING_PREFIX}${itemId}`,
  at,
  until,
  title,
  body,
  planDate,
});

/** The next `limit` rings after `after`, soonest first. */
export async function loadRings(
  store: ClientStore,
  options: { after: UtcInstant; timeZone: TimeZone; hideNames: boolean; limit: number },
): Promise<Ring[]> {
  const { after, hideNames, limit } = options;
  const [rows, starts] = await Promise.all([
    store.repos.tasks.reminders(store.db, after, limit),
    planStarts(store, options),
  ]);
  const reminders = planReminders(rows, hideNames);
  // A task that reminds at the minute it starts rings once.
  const reminded = new Set(reminders.map(({ taskId, at }) => `${taskId} ${at}`));
  const planned = starts.filter(({ taskId, at }) => !reminded.has(`${taskId} ${at}`));
  return [...reminders.map(reminderRing), ...planned.map(startRing)]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, limit);
}

/**
 * What a running PC shows now: due, at most an hour late, and not a start whose item is over,
 * so waking the PC after a weekend doesn't bring a pile of them.
 */
export function dueRings(rings: readonly Ring[], now: UtcInstant): Ring[] {
  const earliest = addMs(now, -PC_LATE_LIMIT_MS);
  return rings.filter(
    ({ at, until }) => at <= now && at >= earliest && (until === null || until > now),
  );
}
