import type { DraftItem, PlanDraft } from './draft';

/**
 * **Replan from now** (docs/product/day-planner.md#2-during-the-day): what is left goes into the
 * hours that are left, in the order it was planned. Done items stay, and their time is free again.
 */

/** In progress, or a time the person set that hasn't come yet. Anything else is placed again. */
function staysPut({ startMin, fixed, length }: DraftItem, now: number): boolean {
  if (startMin === null) return false;
  const inProgress = startMin <= now && now < startMin + length.lengthMin;
  return inProgress || (fixed && startMin > now);
}

/** A draft of a saved plan with what is left of day `index` free to be placed again. */
export function replanDraft(draft: PlanDraft, index: number, now: number): PlanDraft {
  return {
    ...draft,
    items: draft.items.map((item) =>
      item.itemId === null || item.done || item.day !== index || staysPut(item, now)
        ? item
        : { ...item, startMin: null, fixed: false, keepsOrder: true },
    ),
  };
}
