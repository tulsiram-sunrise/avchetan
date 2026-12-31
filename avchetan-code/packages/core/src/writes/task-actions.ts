import { repeatRuleSchema, type UtcInstant } from '@avchetan/shared';
import { z } from 'zod';
import { idArgs, optionalDate } from './args';
import { action } from './define';

/** Writes on tasks: done, cancelled, moved, repeating, reminders (product/tasks-routines-reminders.md). */
export const TASK_ACTIONS = {
  /** A task made by hand, by a taught command's step (docs/product/teach-avchetan.md §1). */
  'task.add': action(
    z.object({ title: z.string(), dueDate: z.string().nullable() }),
    ({ store }, { title, dueDate }) =>
      store.write((tx) => store.repos.tasks.create(tx, { title, dueDate })),
  ),
  // Finishing or cancelling a repeating task makes the next one, never before today (§6).
  'task.setDone': action(
    idArgs.extend({ done: z.boolean() }),
    async ({ store, today: todayOf }, { id, done }) => {
      const today = await todayOf();
      return store.write((tx) =>
        done ? store.repos.tasks.complete(tx, id, today) : store.repos.tasks.reopen(tx, id),
      );
    },
  ),
  // Finishing a task (product/tasks-routines-reminders.md §1). Moving is `task.edit` with a date.
  'task.finish': action(
    idArgs.extend({ note: z.string().nullable().optional() }),
    async ({ store, today: todayOf }, { id, note }) => {
      const today = await todayOf();
      return store.write((tx) => store.repos.tasks.complete(tx, id, today, note));
    },
  ),
  'task.partlyDone': action(
    idArgs.extend({ progressPct: z.number() }),
    ({ store }, { id, progressPct }) =>
      store.write((tx) => store.repos.tasks.partlyDone(tx, id, progressPct)),
  ),
  'task.cancel': action(idArgs, async ({ store, today: todayOf }, { id }) => {
    const today = await todayOf();
    return store.write((tx) => store.repos.tasks.cancel(tx, id, today));
  }),
  // Repeating tasks (§6): the rule is a routine of kind task, the task its first occurrence.
  'task.repeat': action(
    idArgs.extend({ repeatRule: repeatRuleSchema }),
    async ({ store, today: todayOf }, args) => {
      const today = await todayOf();
      return store.write((tx) =>
        store.repos.routines.repeatTask(tx, args.id, args.repeatRule, today),
      );
    },
  ),
  'task.stopRepeating': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.routines.stopRepeating(tx, id)),
  ),
  // A reminder (§7): an instant, or null for none. The repository checks the format.
  'task.setReminder': action(
    idArgs.extend({ remindAt: z.string().max(40).nullable() }),
    ({ store }, { id, remindAt }) =>
      store.write((tx) => store.repos.tasks.setReminder(tx, id, remindAt as UtcInstant | null)),
  ),
  'task.edit': action(
    idArgs.extend({ title: z.string().optional(), dueDate: optionalDate }),
    ({ store }, { id, title, dueDate }) =>
      store.write((tx) =>
        store.repos.tasks.editByUser(tx, id, {
          ...(title === undefined ? {} : { title }),
          ...(dueDate === undefined ? {} : { dueDate }),
        }),
      ),
  ),
};
