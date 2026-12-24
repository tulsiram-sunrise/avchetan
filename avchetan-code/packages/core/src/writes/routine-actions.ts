import { ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import { findStarter, starterFields } from '../routines/starters';
import { idArgs, localDateSchema, routineFields, ruleFields } from './args';
import { action } from './define';

/** Writes on routines and the day's checklist (product/tasks-routines-reminders.md §3–§4). */
export const ROUTINE_ACTIONS = {
  // Routines (product/tasks-routines-reminders.md §3). Each write that can make a routine fall on
  // today also makes today's day, in the same transaction, so the checklist is right at once.
  'routine.create': action(
    routineFields.extend({ today: localDateSchema }),
    ({ store }, { today, ...fields }) =>
      store.write(async (tx) => {
        const routine = await store.repos.routines.create(tx, fields);
        await store.repos.routines.ensureDays(tx, today);
        return routine;
      }),
  ),
  'routine.update': action(
    idArgs.extend(routineFields.shape).extend({ today: localDateSchema }),
    ({ store }, { id, today, ...fields }) =>
      store.write(async (tx) => {
        await store.repos.routines.update(tx, id, fields);
        await store.repos.routines.ensureDays(tx, today);
      }),
  ),
  'routine.addStarters': action(
    z.object({ keys: z.array(z.string()).min(1), today: localDateSchema }),
    ({ store }, { keys, today }) =>
      store.write(async (tx) => {
        for (const key of keys) {
          const starter = findStarter(key);
          if (!starter) throw new ValidationError('invalid_starter', 'The app needs a restart');
          await store.repos.routines.addStarter(tx, key, starterFields(starter, today));
        }
        await store.repos.routines.ensureDays(tx, today);
      }),
  ),
  'routine.pause': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.routines.pause(tx, id)),
  ),
  'routine.resume': action(idArgs.extend({ today: localDateSchema }), ({ store }, { id, today }) =>
    store.write(async (tx) => {
      await store.repos.routines.resume(tx, id);
      await store.repos.routines.ensureDays(tx, today);
    }),
  ),
  'routine.delete': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.routines.remove(tx, id)),
  ),
  // A chore ticked or unticked on the day's checklist (§4).
  'routineDay.setDone': action(
    z.object({ routineId: z.string().min(1), day: localDateSchema, done: z.boolean() }),
    ({ store }, { routineId, day, done }) =>
      store.write((tx) =>
        store.repos.routines.setDayStatus(tx, routineId, day, done ? 'done' : 'open'),
      ),
  ),

  'contextRule.create': action(ruleFields, ({ store }, fields) =>
    store.write((tx) => store.repos.contextRules.create(tx, fields)),
  ),
  'contextRule.update': action(idArgs.extend(ruleFields.shape), ({ store }, { id, ...fields }) =>
    store.write((tx) => store.repos.contextRules.update(tx, id, fields)),
  ),
  'contextRule.setEnabled': action(
    idArgs.extend({ enabled: z.boolean() }),
    ({ store }, { id, enabled }) =>
      store.write((tx) => store.repos.contextRules.setEnabled(tx, id, enabled)),
  ),
};
