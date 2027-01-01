import type { PlanHours } from '@avchetan/db';
import type { PlanItemFields } from '@avchetan/db/sqlite';
import type { WriteArgs } from '../writes/actions';
import { joinHours } from './day-hours';
import {
  type DraftDay,
  type DraftItem,
  draftItems,
  type PlanDraft,
  type PlanSource,
} from './draft';
import { type PlaceDay, type PlaceItem, placeDay, placeDays } from './place';
import { type TimetableRow, timetable } from './timetable';

/** A draft placed: what the preview shows, moving an item, and what is saved. */

export type PlacedItem = { item: DraftItem; startMin: number };
export type DraftDayView = {
  day: DraftDay;
  rows: TimetableRow<DraftItem>[];
  /** What is placed and not done, by time. */
  placed: PlacedItem[];
  unplaced: DraftItem[];
};
export type DraftView = { days: DraftDayView[]; later: DraftItem[] };

/** `nows`: the minute of each day's plan it is now, so nothing is planned in the past. */
function placeDaysOf(draft: PlanDraft, source: PlanSource, nows: readonly number[]): PlaceDay[] {
  return draft.days.map(({ freeHours }, index) => ({
    freeHours,
    blocked: source.days[index]?.hours.blocked ?? [],
    earliest: nows[index] ?? 0,
    breakMin: source.breakMin,
  }));
}

function toPlace(item: DraftItem, lastDate: string): PlaceItem {
  return {
    key: item.key,
    lengthMin: item.length.lengthMin,
    fixedStart: item.startMin,
    part: item.part,
    due: !item.keepsOrder && item.dueDate !== null && item.dueDate <= lastDate,
    offered: item.offered,
  };
}

export function viewDraft(
  draft: PlanDraft,
  source: PlanSource,
  nows: readonly number[],
): DraftView {
  const items = draftItems(draft);
  const byKey = new Map(items.map((item) => [item.key, item]));
  const named = (key: string) => byKey.get(key) as DraftItem;
  const lastDate = draft.days.at(-1)?.date ?? '';
  const results = placeDays(
    placeDaysOf(draft, source, nows),
    items
      .filter(({ done, later }) => !done && later === null)
      .map((item) => ({ ...toPlace(item, lastDate), day: item.day })),
  );
  const days = draft.days.map((day, index): DraftDayView => {
    const placed = (results[index]?.placed ?? []).map(({ key, startMin }) => ({
      item: named(key),
      startMin,
    }));
    const done = items
      .filter((item) => item.done && item.day === index)
      .map((item) => ({ item, startMin: item.startMin ?? 0 }));
    const rows = timetable(
      [...placed, ...done].map(({ item, startMin }) => ({
        from: startMin,
        to: startMin + item.length.lengthMin,
        item,
        done: item.done,
      })),
      source.days[index]?.hours.blocked ?? [],
      day.freeHours,
      nows[index] ?? 0,
    );
    return { day, rows, placed, unplaced: (results[index]?.unplaced ?? []).map(named) };
  });
  return { days, later: items.filter(({ later }) => later !== null) };
}

/** The two items a move swaps, first to last; null when there is none, or its time is set. */
function swapOf(placed: readonly PlacedItem[], key: string, by: -1 | 1) {
  const at = placed.findIndex(({ item }) => item.key === key);
  const other = placed[at + by];
  const one = placed[at];
  if (!one || !other || other.item.fixed) return null;
  return by === -1 ? { first: other, second: one } : { first: one, second: other };
}

export const canMove = (placed: readonly PlacedItem[], key: string, by: -1 | 1): boolean =>
  swapOf(placed, key, by) !== null;

/**
 * The first start from `earliest` on among what is pinned. When a break would push it well past
 * `before`, where the two ended until now, the break is left out.
 */
function startFrom(
  day: PlaceDay,
  pinned: readonly PlaceItem[],
  item: PlaceItem,
  earliest: number,
  before: number,
): number {
  const loose = { ...item, fixedStart: null };
  const first = (breakMin: number) =>
    placeDay({ ...day, earliest: Math.max(day.earliest, earliest), breakMin }, [
      ...pinned,
      loose,
    ]).placed.find(({ key }) => key === item.key)?.startMin;
  const start = first(day.breakMin);
  if (start !== undefined && start + item.lengthMin <= before + day.breakMin) return start;
  // Outside the free hours, as in a plan whose hours were changed, it goes there all the same.
  return first(0) ?? start ?? earliest;
}

/**
 * Moves an item before the one above it, or after the one below. Both then stay where they are
 * put, and the rest is placed again around them.
 */
export function moveItem(
  draft: PlanDraft,
  source: PlanSource,
  nows: readonly number[],
  index: number,
  key: string,
  by: -1 | 1,
): PlanDraft {
  const day = placeDaysOf(draft, source, nows)[index];
  const placed = viewDraft(draft, source, nows).days[index]?.placed ?? [];
  const swap = swapOf(placed, key, by);
  if (!day || !swap) return draft;
  const { first, second } = swap;
  const end = second.startMin + second.item.length.lengthMin;
  const pinned = placed
    .filter(({ item }) => item.startMin !== null && item !== first.item && item !== second.item)
    .map(({ item }) => toPlace(item, ''));
  const head = toPlace(second.item, '');
  const headStart = startFrom(day, pinned, head, first.startMin, end);
  const tailStart = startFrom(
    day,
    [...pinned, { ...head, fixedStart: headStart }],
    toPlace(first.item, ''),
    headStart + head.lengthMin,
    end,
  );
  const starts = new Map([
    [second.item.key, headStart],
    [first.item.key, tailStart],
  ]);
  return {
    ...draft,
    items: draft.items.map((item) => {
      const startMin = starts.get(item.key);
      return startMin === undefined ? item : { ...item, startMin, fixed: false, day: index };
    }),
  };
}

type SaveArgs = WriteArgs<'plan.save'>;
type SaveItem = SaveArgs['days'][number]['items'][number];

function toSave({ item, startMin }: PlacedItem): SaveItem {
  const placed = {
    startMin,
    ...item.length,
    fixed: item.fixed,
    part: item.part,
  };
  if (item.taskId === null && item.itemId === null && item.kind === 'work') {
    return { newTask: true, title: item.title, ...placed };
  }
  return {
    ...(item.itemId ? { id: item.itemId } : {}),
    taskId: item.taskId,
    title: item.taskId === null ? item.title : null,
    kind: item.kind,
    ...placed,
  };
}

/** A saved item nobody changed isn't sent, so what another device did to it meanwhile stays. */
function isChanged(day: DraftDay, next: SaveItem): boolean {
  if ('newTask' in next || !next.id) return true;
  const saved = day.plan?.items.find(({ item }) => item.id === next.id)?.item;
  return (
    !saved ||
    Object.entries(next).some(
      ([field, value]) => saved[field as keyof PlanItemFields & keyof typeof saved] !== value,
    )
  );
}

const sameHours = (a: readonly PlanHours[], b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A plan with nothing in it isn't made. One that exists may end with only what is done, or empty
 * when the rest goes to another day.
 */
function hasNothing({ day, rows, placed }: DraftDayView, later: readonly DraftItem[]): boolean {
  const done = rows.some((row) => row.kind === 'item' && row.item.done);
  return placed.length === 0 && (day.plan === null || (!done && later.length === 0));
}

function dayToSave(view: DraftDayView, later: readonly DraftItem[]): SaveArgs['days'] {
  if (hasNothing(view, later)) return [];
  const { day, rows, placed } = view;
  const freeHours = joinHours(day.freeHours);
  const items = placed.map(toSave).filter((item) => isChanged(day, item));
  // What was removed, replaced, has no room any more or goes to another day leaves the plan.
  const kept = new Set(rows.map((row) => (row.kind === 'item' ? row.item.itemId : null)));
  const remove = (day.plan?.items ?? []).map(({ item }) => item.id).filter((id) => !kept.has(id));
  const same = items.length + remove.length === 0 && sameHours(freeHours, day.plan?.plan.freeHours);
  return same ? [] : [{ planDate: day.date, freeHours, items, remove }];
}

/** What **Save** writes, or null when no day would have anything in it or nothing changed. */
export function draftToSave(view: DraftView): SaveArgs | null {
  const days = view.days.flatMap((day) => dayToSave(day, view.later));
  if (days.length === 0) return null;
  const later = view.later.flatMap(({ taskId, title, later: dueDate }) =>
    dueDate === null ? [] : [{ taskId, title, dueDate }],
  );
  return { days, later };
}
