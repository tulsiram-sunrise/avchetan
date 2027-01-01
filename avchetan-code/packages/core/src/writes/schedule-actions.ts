import { type Routine, routineRule, type Tx } from '@avchetan/db/sqlite';
import { repeatRuleSchema } from '@avchetan/shared';
import { z } from 'zod';
import { localDateSchema, routineFields } from './args';
import { action, type WriteContext } from './define';

/** What a routine was before a schedule changed it. */
const routineBeforeSchema = routineFields.extend({
  id: z.string().min(1),
  repeatRule: repeatRuleSchema,
  holdsTasks: z.boolean().nullable(),
  categoryId: z.string().nullable(),
  tagId: z.string().nullable(),
  paused: z.boolean(),
});
type RoutineBefore = z.infer<typeof routineBeforeSchema>;

/** What `routine.saveSchedule` returns and `routine.undoSchedule` takes. */
export const scheduleUndoSchema = z.object({
  made: z.array(z.string().min(1)),
  changed: z.array(routineBeforeSchema),
});
export type ScheduleUndo = z.infer<typeof scheduleUndoSchema>;

/** Null for a routine that is gone, or that a newer app wrote: it isn't changed. */
function beforeOf(routine: Routine | undefined): RoutineBefore | null {
  const repeatRule = routine && routine.deletedAt === null ? routineRule(routine) : null;
  if (!routine || !repeatRule || (routine.kind !== 'assumed' && routine.kind !== 'confirm')) {
    return null;
  }
  const { id, title, kind, windowStart, windowEnd, holdsTasks, categoryId, tagId } = routine;
  const paused = routine.pausedAt !== null;
  return {
    id,
    title,
    kind,
    repeatRule,
    windowStart,
    windowEnd,
    holdsTasks,
    categoryId,
    tagId,
    paused,
  };
}

async function putBack({ store }: WriteContext, tx: Tx, before: RoutineBefore) {
  const { id, paused, ...fields } = before;
  const now = await store.repos.routines.getById(tx, id);
  if (!now || now.deletedAt !== null) return;
  await store.repos.routines.update(tx, id, fields);
  if (paused) await store.repos.routines.pause(tx, id);
}

/** Writes on a regular schedule made by the day planner (docs/product/day-planner.md §3). */
export const SCHEDULE_ACTIONS = {
  /**
   * Adds and changes routines, all or nothing. A paused one that is changed runs again. One that
   * was deleted meanwhile is added anew. What it returns is for `routine.undoSchedule`.
   */
  'routine.saveSchedule': action(
    z.object({
      today: localDateSchema,
      lines: z.array(routineFields.extend({ id: z.string().min(1).nullable() })).min(1),
    }),
    ({ store }, { today, lines }) =>
      store.write(async (tx) => {
        const undo: ScheduleUndo = { made: [], changed: [] };
        for (const { id, ...fields } of lines) {
          const before = id ? beforeOf(await store.repos.routines.getById(tx, id)) : null;
          if (!before) {
            undo.made.push((await store.repos.routines.create(tx, fields)).id);
            continue;
          }
          const { categoryId, tagId } = before;
          await store.repos.routines.update(tx, before.id, { ...fields, categoryId, tagId });
          if (before.paused) await store.repos.routines.resume(tx, before.id);
          undo.changed.push(before);
        }
        await store.repos.routines.ensureDays(tx, today);
        return undo;
      }),
  ),
  'routine.undoSchedule': action(scheduleUndoSchema, (context, { made, changed }) =>
    context.store.write(async (tx) => {
      for (const id of made) await context.store.repos.routines.remove(tx, id);
      for (const before of changed) await putBack(context, tx, before);
    }),
  ),
};
