import { planUndoSchema, scheduleUndoSchema } from '@avchetan/core';
import { useAction } from '../queries/organize';
import { useUndo } from './undo-bar';

/** Shows *Undo* for a plan just saved or removed; `value` is what that write returned. */
export function useOfferPlanUndo() {
  const undo = useAction('plan.undo');
  const { offer } = useUndo();
  return (message: string, value: unknown) => {
    // It crossed between windows, so it is checked before it is used.
    const before = planUndoSchema.safeParse(value);
    if (before.success) offer({ message, undo: () => undo.mutateAsync(before.data) });
  };
}

/** The same for a regular schedule just saved. */
export function useOfferScheduleUndo() {
  const undo = useAction('routine.undoSchedule');
  const { offer } = useUndo();
  return (message: string, value: unknown) => {
    const before = scheduleUndoSchema.safeParse(value);
    if (before.success) offer({ message, undo: () => undo.mutateAsync(before.data) });
  };
}
