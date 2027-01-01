import type { PlanUndo, ScheduleUndo } from '@avchetan/core';
import { useAction } from '../queries/entries';
import { useUndo } from './undo-bar';

/** Shows *Undo* for a plan just saved or removed; `before` is what that write returned. */
export function useOfferPlanUndo() {
  const undo = useAction('plan.undo');
  const { offer } = useUndo();
  return (message: string, before: PlanUndo) =>
    offer({ message, undo: () => undo.mutateAsync(before) });
}

/** The same for a regular schedule just saved. */
export function useOfferScheduleUndo() {
  const undo = useAction('routine.undoSchedule');
  const { offer } = useUndo();
  return (message: string, before: ScheduleUndo) =>
    offer({ message, undo: () => undo.mutateAsync(before) });
}
