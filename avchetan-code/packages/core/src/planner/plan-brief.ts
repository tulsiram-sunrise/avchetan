import { type ClientStore, type PlanOnDay, planItemDone, type Task } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';

/**
 * The daily brief's line about the day's plan (docs/product/day-planner.md#6-the-daily-brief):
 * counted by the app as it is now, never written by the model. Null without a plan.
 */
export function planBriefText(plan: PlanOnDay | null | undefined): string | null {
  if (!plan || plan.items.length === 0) return null;
  return `Your plan: ${plan.items.filter(planItemDone).length} of ${plan.items.length} done.`;
}

/**
 * The day's due tasks, and the ones planned for it that are still open although they are due
 * another day: what the brief may say was missed, each once.
 */
export async function dueOrPlanned(
  store: ClientStore,
  day: LocalDate,
  due: readonly Task[],
): Promise<Task[]> {
  const plan = await store.repos.dayPlans.on(store.db, day);
  const known = new Set(due.map(({ id }) => id));
  const planned = (plan?.items ?? []).flatMap(({ task }) =>
    task !== null && task.completedAt === null && !known.has(task.id) ? [task] : [],
  );
  return [...due, ...planned];
}
