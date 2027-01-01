import {
  DbError,
  derivedId,
  isValidLocalDate,
  type LocalDate,
  ValidationError,
} from '@avchetan/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { freeHoursSchema, MAX_PLAN_ITEM_MIN, MAX_PLAN_MIN } from '../../schema/day-plans';
import { DAY_PARTS, PLAN_ITEM_KINDS, PLAN_LENGTH_SOURCES } from '../../schema/enums';
import { dayPlans, planItems, tasks } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import {
  getById,
  insertSynced,
  live,
  type RepoDeps,
  type Row,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';
import type { Task } from './tasks';

/**
 * Day plans (ADR-0046, docs/product/day-planner.md): one plan for a date, and a row per item. An
 * item with a task never copies the task's title or done state; they are read from the task.
 */

export type DayPlan = Row<typeof dayPlans>;
export type PlanItem = Row<typeof planItems>;
/** An item with its task, when it has one. */
export type PlannedItem = { item: PlanItem; task: Task | null };
export type PlanOnDay = { plan: DayPlan; items: PlannedItem[] };

/** Where an item is and what it is: all a save may change. Done and its real length stay. */
export const planItemFieldsSchema = z
  .object({
    /** The item to change; left out, a new one. */
    id: z.uuid().optional(),
    taskId: z.uuid().nullable(),
    title: z.string().trim().min(1).nullable(),
    kind: z.enum(PLAN_ITEM_KINDS),
    startMin: z.int().min(0).max(MAX_PLAN_MIN),
    lengthMin: z.int().min(1).max(MAX_PLAN_ITEM_MIN),
    /** The person set the time, so placing again leaves it there. */
    fixed: z.boolean(),
    lengthSource: z.enum(PLAN_LENGTH_SOURCES),
    part: z.enum(DAY_PARTS).nullable(),
  })
  .refine((item) => (item.taskId === null) !== (item.title === null), 'A task or a title')
  .refine((item) => item.startMin + item.lengthMin <= MAX_PLAN_MIN, 'Ends after the plan');
export type PlanItemFields = z.infer<typeof planItemFieldsSchema>;

/** A plan as it was, to put back: what `save` and `remove` return for Undo. */
export const planBeforeSchema = z
  .object({
    freeHours: freeHoursSchema,
    notify: z.boolean(),
    items: z.array(planItemFieldsSchema),
  })
  .nullable();
export type PlanBefore = z.infer<typeof planBeforeSchema>;

export type PlanChange = {
  planDate: LocalDate;
  freeHours: z.infer<typeof freeHoursSchema>;
  /** Items to add, or to change by ID. */
  items: readonly PlanItemFields[];
  /** Items to take out. Any other item stays, such as one another device just added. */
  remove?: readonly string[];
};

/** The same day planned on two devices is one plan. */
export const dayPlanId = (planDate: LocalDate) => derivedId('day_plan', planDate);

/** An item's title: its task's, or its own. */
export const planItemTitle = ({ item, task }: PlannedItem) => task?.title ?? item.title ?? '';

/** Done: the task's own state when it has one. */
export const planItemDone = ({ item, task }: PlannedItem) =>
  (task ? task.completedAt : item.doneAt) !== null;

function check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  // Where it is wrong, never the text itself (non-negotiable rule 11).
  throw new ValidationError('invalid_plan', 'A plan that can’t be saved', {
    details: { paths: parsed.error.issues.map((issue) => issue.path.map(String).join('.')) },
  });
}

function checkDate(planDate: string) {
  if (!isValidLocalDate(planDate)) {
    throw new ValidationError('invalid_date', 'Invalid date', { details: { planDate } });
  }
}

const fieldsOf = (item: PlanItem) => ({
  id: item.id,
  taskId: item.taskId,
  title: item.title,
  kind: item.kind,
  startMin: item.startMin,
  lengthMin: item.lengthMin,
  fixed: item.fixed,
  lengthSource: item.lengthSource,
  part: item.part,
});

const sameFields = (row: PlanItem, next: Record<string, unknown>) =>
  Object.entries(next).every(([key, value]) => row[key as keyof PlanItem] === value);

export function dayPlansRepo(deps: RepoDeps) {
  const liveItems = (db: ClientDb | Tx, planId: string) =>
    db
      .select()
      .from(planItems)
      .where(and(eq(planItems.planId, planId), live(planItems)))
      .orderBy(asc(planItems.startMin), asc(planItems.createdAt), asc(planItems.id));

  async function livePlan(db: ClientDb | Tx, planDate: LocalDate) {
    const plan = await getById(db, dayPlans, dayPlanId(planDate));
    return plan?.deletedAt === null ? plan : undefined;
  }

  async function liveItem(tx: Tx, id: string): Promise<PlanItem> {
    const item = await getById(tx, planItems, id);
    if (!item || item.deletedAt !== null) {
      throw new DbError('not_found', 'Plan item not found', { details: { id } });
    }
    return item;
  }

  async function checkTasks(tx: Tx, items: readonly PlanItemFields[]) {
    const wanted = new Set(items.flatMap(({ taskId }) => taskId ?? []));
    if (wanted.size === 0) return;
    const found = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(inArray(tasks.id, [...wanted]), live(tasks)));
    if (found.length !== wanted.size) throw new DbError('not_found', 'Task not found');
  }

  /** Adds or changes one item, or brings a removed one back. One that is the same isn't written. */
  async function putItem(tx: Tx, planId: string, { id, ...fields }: PlanItemFields) {
    const values = { ...fields, planId };
    const existing = id ? await getById(tx, planItems, id) : undefined;
    if (!existing) {
      const row = { ...values, doneAt: null, actualMin: null };
      await insertSynced(tx, deps, planItems, id ? { ...row, id } : row);
    } else if (existing.deletedAt !== null) {
      await upsertSynced(tx, deps, planItems, { ...values, id: existing.id });
    } else if (!sameFields(existing, values)) {
      await updateSynced(tx, deps, planItems, existing.id, values);
    }
  }

  async function snapshot(tx: Tx, planDate: LocalDate): Promise<PlanBefore> {
    const plan = await livePlan(tx, planDate);
    if (!plan) return null;
    const items = (await liveItems(tx, plan.id)).map(fieldsOf);
    // Read like any stored row: a value from a newer device isn't something to put back.
    const before = planBeforeSchema.safeParse({
      freeHours: plan.freeHours,
      notify: plan.notify,
      items: items.filter((item) => planItemFieldsSchema.safeParse(item).success),
    });
    return before.success ? before.data : { freeHours: [], notify: plan.notify, items: [] };
  }

  /** The day's plan row with these hours; a plan removed before starts again, with no items. */
  async function putPlan(tx: Tx, planDate: LocalDate, freeHours: PlanChange['freeHours']) {
    const id = dayPlanId(planDate);
    const plan = await livePlan(tx, planDate);
    if (!plan) {
      // An item another device added to the removed plan would come back with it.
      const left = await liveItems(tx, id);
      await softDeleteSynced(
        tx,
        deps,
        planItems,
        left.map((item) => item.id),
      );
      return upsertSynced(tx, deps, dayPlans, { id, planDate, freeHours, notify: false });
    }
    if (JSON.stringify(plan.freeHours) === JSON.stringify(freeHours)) return plan;
    return updateSynced(tx, deps, dayPlans, id, { freeHours });
  }

  async function remove(tx: Tx, planDate: LocalDate): Promise<PlanBefore> {
    checkDate(planDate);
    const before = await snapshot(tx, planDate);
    const id = dayPlanId(planDate);
    const items = await liveItems(tx, id);
    await softDeleteSynced(
      tx,
      deps,
      planItems,
      items.map((item) => item.id),
    );
    await softDeleteSynced(tx, deps, dayPlans, [id]);
    return before;
  }

  return {
    /**
     * Makes the day's plan or changes it, and returns it as it was, for Undo. Only the items
     * named change, so an item another device added or ticked meanwhile is left alone.
     */
    async save(tx: Tx, change: PlanChange): Promise<PlanBefore> {
      const { planDate } = change;
      checkDate(planDate);
      const freeHours = check(freeHoursSchema, change.freeHours);
      const items = check(z.array(planItemFieldsSchema), change.items);
      await checkTasks(tx, items);
      const before = await snapshot(tx, planDate);
      const plan = await putPlan(tx, planDate, freeHours);
      for (const item of items) await putItem(tx, plan.id, item);
      await softDeleteSynced(tx, deps, planItems, change.remove ?? []);
      return before;
    },

    /** Takes the plan and its items away; their tasks stay. Returns it as it was, for Undo. */
    remove,

    /** Undo: the day's plan as it was before a save or a removal. What was ticked since stays. */
    async restore(tx: Tx, planDate: LocalDate, before: PlanBefore): Promise<void> {
      checkDate(planDate);
      if (!before) {
        await remove(tx, planDate);
        return;
      }
      const { freeHours, notify, items } = check(planBeforeSchema.unwrap(), before);
      const plan = await putPlan(tx, planDate, freeHours);
      if (plan.notify !== notify) await updateSynced(tx, deps, dayPlans, plan.id, { notify });
      const kept = new Set(items.map(({ id }) => id));
      const added = (await liveItems(tx, plan.id)).filter(({ id }) => !kept.has(id));
      await softDeleteSynced(
        tx,
        deps,
        planItems,
        added.map(({ id }) => id),
      );
      for (const item of items) await putItem(tx, plan.id, item);
    },

    /**
     * The day's plan in the order of its times, or null. An item whose task was deleted or
     * cancelled is left out; it comes back with its task.
     */
    async on(db: ClientDb, planDate: LocalDate): Promise<PlanOnDay | null> {
      const plan = await livePlan(db, planDate);
      if (!plan) return null;
      const rows = await liveItems(db, plan.id);
      const ids = rows.flatMap(({ taskId }) => taskId ?? []);
      const found =
        ids.length > 0
          ? await db
              .select()
              .from(tasks)
              .where(and(inArray(tasks.id, ids), live(tasks)))
          : [];
      const byId = new Map(found.map((task) => [task.id, task]));
      const items = rows.flatMap((item): PlannedItem[] => {
        if (item.taskId === null) return [{ item, task: null }];
        const task = byId.get(item.taskId);
        return task && task.cancelledAt === null ? [{ item, task }] : [];
      });
      return { plan, items };
    },

    /** One live item, to see whether ticking it means ticking its task. */
    item: liveItem,

    /** Ticks an item that has no task, or opens it again. */
    async setDone(tx: Tx, id: string, done: boolean): Promise<PlanItem> {
      const item = await liveItem(tx, id);
      if (item.taskId !== null) {
        throw new ValidationError('invalid_plan', 'This item’s task holds whether it is done');
      }
      return updateSynced(tx, deps, planItems, id, { doneAt: done ? deps.clock.now() : null });
    },

    /** How long it really took, as the person corrected it; null takes the correction back. */
    async setActual(tx: Tx, id: string, minutes: number | null): Promise<PlanItem> {
      const actualMin = check(z.int().min(1).max(MAX_PLAN_ITEM_MIN).nullable(), minutes);
      await liveItem(tx, id);
      return updateSynced(tx, deps, planItems, id, { actualMin });
    },

    /** *Notify me at each start*, for one plan. */
    async setNotify(tx: Tx, planDate: LocalDate, notify: boolean): Promise<DayPlan> {
      const plan = await livePlan(tx, planDate);
      if (!plan) throw new DbError('not_found', 'Plan not found', { details: { planDate } });
      return updateSynced(tx, deps, dayPlans, plan.id, { notify });
    },
  };
}
