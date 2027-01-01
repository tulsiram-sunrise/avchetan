import type { PlanItem } from '@avchetan/db/sqlite';
import { type PlaceDay, type PlacedDay, type PlaceItem, placeDay } from './place';

/**
 * **Replan from now** (docs/product/day-planner.md#2-during-the-day): what is left goes into the
 * hours that are left, in the order it was planned. `day.earliest` is now.
 */

type Item = Pick<PlanItem, 'id' | 'startMin' | 'lengthMin' | 'fixed' | 'part'>;

/**
 * Where a planned item may go now. One in progress stays where it is, and so does a fixed one
 * that hasn't started; one whose time has passed is placed like any other.
 */
function toPlace(item: Item, now: number): PlaceItem {
  const inProgress = item.startMin <= now && now < item.startMin + item.lengthMin;
  const stays = inProgress || (item.fixed && item.startMin > now);
  return {
    key: item.id,
    lengthMin: item.lengthMin,
    fixedStart: stays ? item.startMin : null,
    part: item.part,
    due: false,
    offered: false,
  };
}

/** `items`: the plan's items that aren't done. Done ones stay, and their time is free again. */
export function replanDay(day: PlaceDay, items: readonly Item[]): PlacedDay {
  const inOrder = [...items].sort((a, b) => a.startMin - b.startMin);
  return placeDay(
    day,
    inOrder.map((item) => toPlace(item, day.earliest)),
  );
}
