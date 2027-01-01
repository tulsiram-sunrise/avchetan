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

/** One day's plan to make or change. */
const planDaySchema = z.object({
  planDate: localDateSchema,
  freeHours: freeHoursSchema,
  items: z.array(planItemSchema),
  remove: z.array(z.string().min(1)).optional(),
});

/** *Another day*: a new task due then, or an open one whose due day moves. */
const laterSchema = z.object({
  taskId: z.string().min(1).nullable(),
  title: z.string(),
  dueDate: localDateSchema,
});

/** What `plan.save` and `plan.remove` return and `plan.undo` takes. */
export const planUndoSchema = z.object({
  days: z.array(z.object({ planDate: localDateSchema, before: planBeforeSchema })),
  madeTaskIds: z.array(z.string().min(1)),
  moved: z.array(
    z.object({
      id: z.string().min(1),
      dueDate: z.string().nullable(),
      remindAt: z.string().nullable(),
    }),
  ),
});
export type PlanUndo = z.infer<typeof planUndoSchema>;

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

async function putLater(
  { store }: WriteContext,
  tx: Tx,
  { taskId, title, dueDate }: z.output<typeof laterSchema>,
  undo: PlanUndo,
) {
  if (taskId === null) {
    undo.madeTaskIds.push((await store.repos.tasks.create(tx, { title, dueDate })).id);
    return;
  }
  const before = await store.repos.tasks.getById(tx, taskId);
  if (!before) return;
  await store.repos.tasks.editByUser(tx, taskId, { dueDate });
  undo.moved.push({ id: taskId, dueDate: before.dueDate, remindAt: before.remindAt });
}

/** Writes on day plans (docs/product/day-planner.md, ADR-0046). */
export const PLAN_ACTIONS = {
  /**
   * The plans of one or more days, their items, their new tasks and what goes to another day, all
   * or nothing. What it returns is for `plan.undo`.
   */
  'plan.save': action(
    z.object({ days: z.array(planDaySchema).min(1), later: z.array(laterSchema).optional() }),
    (context, { days, later = [] }) =>
      context.store.write(async (tx) => {
        const undo: PlanUndo = { days: [], madeTaskIds: [], moved: [] };
        for (const { planDate, freeHours, items, remove = [] } of days) {
          const placed = [];
          for (const item of items) {
            placed.push(await withTask(context, tx, planDate, item, undo.madeTaskIds));
          }
          const change = { planDate, freeHours, items: placed, remove };
          const before = await context.store.repos.dayPlans.save(tx, change);
          undo.days.push({ planDate, before });
        }
        for (const each of later) await putLater(context, tx, each, undo);
        return undo;
      }),
  ),
  /** Takes the plan away and leaves its tasks. What it returns is for `plan.undo`. */
  'plan.remove': action(z.object({ planDate: localDateSchema }), ({ store }, { planDate }) =>
    store.write(async (tx): Promise<PlanUndo> => {
      const before = await store.repos.dayPlans.remove(tx, planDate);
      return { days: [{ planDate, before }], madeTaskIds: [], moved: [] };
    }),
  ),
  'plan.undo': action(planUndoSchema, ({ store }, { days, madeTaskIds, moved }) =>
    store.write(async (tx) => {
      for (const { planDate, before } of days) {
        await store.repos.dayPlans.restore(tx, planDate, before);
      }
      for (const id of madeTaskIds) await store.repos.tasks.softDelete(tx, id);
      for (const { id, dueDate, remindAt } of moved) {
        await store.repos.tasks.editByUser(tx, id, { dueDate });
        await store.repos.tasks.setReminder(tx, id, remindAt);
      }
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
