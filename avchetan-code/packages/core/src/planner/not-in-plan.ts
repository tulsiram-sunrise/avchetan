import type { PlanOnDay, Task } from '@avchetan/db/sqlite';

/** A day's tasks without those its plan already lists, so Today shows each thing once. */
export function notInPlan<T extends Pick<Task, 'id'>>(
  tasks: readonly T[],
  plan: PlanOnDay | null | undefined,
): T[] {
  const planned = new Set(plan?.items.map(({ item }) => item.taskId));
  return tasks.filter((task) => !planned.has(task.id));
}
