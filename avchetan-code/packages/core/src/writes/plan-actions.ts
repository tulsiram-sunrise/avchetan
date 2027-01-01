import { freeHoursSchema } from '@avchetan/db';
import { planBeforeSchema, planItemFieldsSchema, type Tx } from '@avchetan/db/sqlite';
import { z } from 'zod';
import { PLAN_BREAK_PREFERENCE, planBreakSchema } from '../planner/settings';
import { idArgs, localDateSchema } from './args';
import { action, type WriteContext } from './define';

/** Something new to do: it becomes a task due that day when the plan is saved. */
const newTaskItemSchema = z.object({
  newTask: z.literal(true),
  title: z.string(),
  startMin: z.int(),
  lengthMin: z.int(),
  fixed: z.boolean(),
  lengthSource: planItemFieldsSchema.shape.lengthSource,
  part: planItemFieldsSchema.shape.part,
});

const planItemSchema = z.union([newTaskItemSchema, planItemFieldsSchema]);

/** The item to save, with its new task made first when it needs one. */
async function withTask(
  { store }: WriteContext,
  tx: Tx,
  planDate: string,
  item: z.output<typeof planItemSchema>,
  madeTaskIds: string[],
) {
  if (!('newTask' in item)) return item;
  const { newTask: _, title, ...placed } = item;
  const task = await store.repos.tasks.create(tx, { title, dueDate: planDate });
  madeTaskIds.push(task.id);
  return { ...placed, kind: 'work' as const, taskId: task.id, title: null };
}

/** Writes on day plans (docs/product/day-planner.md, ADR-0046). */
export const PLAN_ACTIONS = {
  /** The plan, its items and its new tasks, all or nothing. What it returns is for `plan.undo`. */
  'plan.save': action(
    z.object({
      planDate: localDateSchema,
      freeHours: freeHoursSchema,
      items: z.array(planItemSchema),
      remove: z.array(z.string().min(1)).optional(),
    }),
    (context, { planDate, freeHours, items, remove = [] }) =>
      context.store.write(async (tx) => {
        const madeTaskIds: string[] = [];
        const placed = [];
        for (const item of items) {
          placed.push(await withTask(context, tx, planDate, item, madeTaskIds));
        }
        const before = await context.store.repos.dayPlans.save(tx, {
          planDate,
          freeHours,
          items: placed,
          remove,
        });
        return { planDate, before, madeTaskIds };
      }),
  ),
  /** Takes the plan away and leaves its tasks. What it returns is for `plan.undo`. */
  'plan.remove': action(z.object({ planDate: localDateSchema }), ({ store }, { planDate }) =>
    store.write(async (tx) => ({
      planDate,
      before: await store.repos.dayPlans.remove(tx, planDate),
      madeTaskIds: [] as string[],
    })),
  ),
  'plan.undo': action(
    z.object({
      planDate: localDateSchema,
      before: planBeforeSchema,
      madeTaskIds: z.array(z.string().min(1)),
    }),
    ({ store }, { planDate, before, madeTaskIds }) =>
      store.write(async (tx) => {
        await store.repos.dayPlans.restore(tx, planDate, before);
        for (const id of madeTaskIds) await store.repos.tasks.softDelete(tx, id);
      }),
  ),
  'plan.setNotify': action(
    z.object({ planDate: localDateSchema, notify: z.boolean() }),
    ({ store }, { planDate, notify }) =>
      store.write((tx) => store.repos.dayPlans.setNotify(tx, planDate, notify)),
  ),
  /** Settings: the break after an item of an hour or more, 0 for none; on every device. */
  'plan.setBreak': action(z.object({ minutes: planBreakSchema }), ({ store }, { minutes }) =>
    store.write((tx) => store.repos.preferences.save(tx, PLAN_BREAK_PREFERENCE, minutes)),
  ),
  /** One tap: an item with a task finishes the task, which is what the plan shows. */
  'planItem.setDone': action(
    idArgs.extend({ done: z.boolean() }),
    async ({ store, today: todayOf }, { id, done }) => {
      const today = await todayOf();
      return store.write(async (tx) => {
        const { taskId } = await store.repos.dayPlans.item(tx, id);
        if (taskId === null) await store.repos.dayPlans.setDone(tx, id, done);
        else if (done) await store.repos.tasks.complete(tx, taskId, today);
        else await store.repos.tasks.reopen(tx, taskId);
      });
    },
  ),
  'planItem.setActual': action(
    idArgs.extend({ minutes: z.int().nullable() }),
    ({ store }, { id, minutes }) =>
      store.write((tx) => store.repos.dayPlans.setActual(tx, id, minutes)),
  ),
};
