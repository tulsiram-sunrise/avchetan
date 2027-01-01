import { type PlannedItem, planItemDone } from '@avchetan/db/sqlite';
import type { LocalDate, TimeZone } from '@avchetan/shared';
import { planMinute, STEP_MIN } from './minutes';

/**
 * *Took about*, in minutes, for a done item; null for one that isn't. What you corrected, else
 * from its start to when it was ticked. A tick much too early or late says nothing about the
 * length, so then it is the planned one.
 */
export function tookMinutes(
  planned: PlannedItem,
  planDate: LocalDate,
  timeZone: TimeZone,
): number | null {
  const { item, task } = planned;
  const doneAt = task ? task.completedAt : item.doneAt;
  if (!planItemDone(planned) || doneAt === null) return null;
  if (item.actualMin !== null) return item.actualMin;
  const elapsed = planMinute(doneAt, timeZone, planDate) - item.startMin;
  const likely = elapsed >= item.lengthMin / 2 && elapsed <= item.lengthMin * 2;
  return likely ? Math.max(STEP_MIN, Math.round(elapsed / STEP_MIN) * STEP_MIN) : item.lengthMin;
}
