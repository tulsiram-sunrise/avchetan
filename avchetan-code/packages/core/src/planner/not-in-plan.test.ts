import type { PlanOnDay } from '@avchetan/db/sqlite';
import { expect, it } from 'vitest';
import { notInPlan } from './not-in-plan';

it('leaves out the tasks the plan lists, and nothing without a plan', () => {
  const tasks = [{ id: 'a' }, { id: 'b' }];
  const plan = { items: [{ item: { taskId: 'a' } }, { item: { taskId: null } }] };
  expect(notInPlan(tasks, plan as unknown as PlanOnDay)).toEqual([{ id: 'b' }]);
  expect(notInPlan(tasks, null)).toEqual(tasks);
});
