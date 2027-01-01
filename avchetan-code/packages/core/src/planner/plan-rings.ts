import {
  type ClientStore,
  type PlannedItem,
  planItemDone,
  planItemTitle,
} from '@avchetan/db/sqlite';
import {
  addDays,
  type LocalDate,
  localDate,
  type TimeZone,
  type UtcInstant,
} from '@avchetan/shared';
import { instantAt } from '../routines/checklist';
import { DAY_MIN, planTime } from './minutes';
import { planSpan } from './timetable';

/** One start of a plan with *Notify me at each start* on (docs/product/day-planner.md#2-during-the-day). */
export type PlanStart = {
  itemId: string;
  taskId: string | null;
  planDate: LocalDate;
  at: UtcInstant;
  /** When the item is over, and its start isn't worth telling any more. */
  until: UtcInstant;
  title: string;
  body: string;
};

/** A plan's minute as an instant, by the clock on the wall where you are. */
const instantOf = (date: LocalDate, minute: number, timeZone: TimeZone): UtcInstant =>
  instantAt(addDays(date, Math.floor(minute / DAY_MIN)), planTime(minute), timeZone);

function startOf(
  { item, task }: PlannedItem,
  planDate: LocalDate,
  options: { timeZone: TimeZone; hide: boolean },
): PlanStart {
  const from = item.startMin;
  const to = from + item.lengthMin;
  return {
    itemId: item.id,
    taskId: item.taskId,
    planDate,
    at: instantOf(planDate, from, options.timeZone),
    until: instantOf(planDate, to, options.timeZone),
    title: options.hide ? 'Next in your plan' : planItemTitle({ item, task }),
    body: `${planSpan({ from, to })}. Tap to open your plan.`,
  };
}

/**
 * The starts after `after` of everything still to do in the plans that notify, soonest first.
 * Nothing is named while the app lock is on (`hideNames`), nor ever a task from a private entry.
 */
export async function planStarts(
  store: ClientStore,
  options: { after: UtcInstant; timeZone: TimeZone; hideNames: boolean },
): Promise<PlanStart[]> {
  const { after, timeZone, hideNames } = options;
  const { db, queries, repos } = store;
  // Yesterday's plan can still run after midnight.
  const dates = await queries.notifyingPlanDates(db, addDays(localDate(after, timeZone), -1));
  const plans = await Promise.all(
    dates.map(async (date) => ({ date, items: (await repos.dayPlans.on(db, date))?.items ?? [] })),
  );
  const logIds = plans.flatMap(({ items }) => items.flatMap(({ task }) => task?.rawLogId ?? []));
  const shareable = new Set(
    (await queries.logsById(db, logIds, { includePrivate: false })).map(({ id }) => id),
  );
  const isPrivate = ({ task }: PlannedItem) =>
    task !== null && task.rawLogId !== null && !shareable.has(task.rawLogId);
  return plans
    .flatMap(({ date, items }) =>
      items
        .filter((each) => !planItemDone(each))
        .map((each) => startOf(each, date, { timeZone, hide: hideNames || isPrivate(each) })),
    )
    .filter(({ at }) => at > after)
    .sort((a, b) => a.at.localeCompare(b.at));
}
