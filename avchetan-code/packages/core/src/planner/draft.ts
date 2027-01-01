import { type DayPart, MAX_PLAN_MIN, type PlanHours, readFreeHours } from '@avchetan/db';
import { type PlanOnDay, planItemDone, planItemTitle, type Task } from '@avchetan/db/sqlite';
import type { LocalDate, LocalTime } from '@avchetan/shared';
import { type DayHours, type FreeHours, freeHoursFor } from './day-hours';
import { type Length, type LengthSample, lengthFor } from './lengths';
import { DAY_MIN, minuteOfDay } from './minutes';

/**
 * A plan being made, before it is saved (docs/product/day-planner.md#the-preview): what each app's
 * *Plan my day* page holds and changes. Plain values and functions; draft-view.ts places it.
 */

/** What the device knows about the days being planned; read by `planSourceQuery`. */
export type PlanSource = {
  days: { date: LocalDate; hours: DayHours; plan: PlanOnDay | null }[];
  /** Open tasks, to recognise a typed one. */
  openTasks: Task[];
  /** Open tasks overdue or due by the last day, offered to tick. */
  dueTasks: Task[];
  samples: LengthSample[];
  breakMin: number;
};

export type DraftItem = {
  key: string;
  /** The saved item it changes; null for a new one. */
  itemId: string | null;
  /** Null with `work` on a new item: saving makes its task. */
  taskId: string | null;
  title: string;
  kind: 'work' | 'break';
  length: Length;
  /** Where it has to stay: a time the person set, a move, or where the saved plan has it. */
  startMin: number | null;
  /** The person set the time. */
  fixed: boolean;
  part: DayPart | null;
  /** The linked task's due day. */
  dueDate: LocalDate | null;
  /** A ticked task, not something typed: it never pushes out what was typed. */
  offered: boolean;
  /** Being replanned: it goes in the order it was planned, not before the rest as a due task. */
  keepsOrder: boolean;
  /** Which of the days; null for the first with room. */
  day: number | null;
  done: boolean;
  /** *Another day*: the day it is due instead of being planned. */
  later: LocalDate | null;
};

export type DraftDay = {
  date: LocalDate;
  freeHours: PlanHours[];
  hoursFrom: FreeHours['source'];
  /** The plan it had when the draft was started. */
  plan: PlanOnDay | null;
  /** *Replace it*: what isn't done in that plan goes. */
  replace: boolean;
};

export type PlanDraft = { days: DraftDay[]; items: DraftItem[]; nextKey: number };

function savedItems(plan: PlanOnDay, day: number): DraftItem[] {
  return plan.items.map(({ item, task }) => ({
    key: item.id,
    itemId: item.id,
    taskId: item.taskId,
    title: planItemTitle({ item, task }),
    kind: item.kind,
    length: { lengthMin: item.lengthMin, lengthSource: item.lengthSource },
    startMin: item.startMin,
    fixed: item.fixed,
    part: item.part,
    dueDate: task?.dueDate ?? null,
    offered: false,
    keepsOrder: false,
    day,
    done: planItemDone({ item, task }),
    later: null,
  }));
}

/** A draft for the days of `source`, holding the plans they already have. */
export function startDraft(source: PlanSource): PlanDraft {
  return {
    days: source.days.map(({ date, hours, plan }) => {
      const free = freeHoursFor(plan ? readFreeHours(plan.plan.freeHours) : [], hours);
      return { date, freeHours: free.hours, hoursFrom: free.source, plan, replace: false };
    }),
    items: source.days.flatMap(({ plan }, day) => (plan ? savedItems(plan, day) : [])),
    nextKey: 1,
  };
}

/** The same new items for other days: hours the person set go along, places don't. */
export function moveDraft(draft: PlanDraft, source: PlanSource): PlanDraft {
  const next = startDraft(source);
  const taken = new Set(next.items.flatMap(({ taskId }) => taskId ?? []));
  const carried = draft.items
    .filter(({ itemId, taskId }) => itemId === null && !(taskId && taken.has(taskId)))
    .map((item) => ({
      ...item,
      startMin: item.fixed ? item.startMin : null,
      day: item.day !== null && item.day < next.days.length ? item.day : null,
      later: null,
    }));
  const days = next.days.map((day, index): DraftDay => {
    const before = draft.days[index];
    if (day.plan || !before || before.plan || before.hoursFrom !== 'given') return day;
    return { ...day, freeHours: before.freeHours, hoursFrom: 'given' };
  });
  return { days, items: [...next.items, ...carried], nextKey: draft.nextKey };
}

/**
 * The items the saved plan will hold: all of them, or the done and new ones when replacing. A task
 * added while replacing is there once when the old plan, which has it too, is kept after all.
 */
export function draftItems({ days, items }: PlanDraft): DraftItem[] {
  const kept = items.filter(
    ({ itemId, done, day }) => itemId === null || done || !(day !== null && days[day]?.replace),
  );
  const saved = new Set(kept.flatMap(({ itemId, taskId }) => (itemId && taskId ? taskId : [])));
  return kept.filter(({ itemId, taskId }) => itemId !== null || !taskId || !saved.has(taskId));
}

/** Something typed. What isn't given is null. */
export type TypedItem = {
  title: string;
  lengthMin: number | null;
  aiGuess: number | null;
  startMin: number | null;
  part: DayPart | null;
  kind: DraftItem['kind'];
  day: number | null;
};

/** What was done with a typed item when it isn't simply added. */
export type TypedNote =
  | { kind: 'linked'; title: string }
  | { kind: 'already'; title: string }
  | { kind: 'routine'; title: string; from: number };

const plain = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

function routineNamed(title: string, source: PlanSource, day: number | null) {
  const days = day === null ? source.days : source.days.slice(day, day + 1);
  return days
    .flatMap(({ hours }) => [...hours.blocked, ...hours.holding])
    .find((each) => each.from < DAY_MIN && plain(each.title) === plain(title));
}

const unplacedItem = {
  itemId: null,
  startMin: null,
  fixed: false,
  part: null,
  keepsOrder: false,
  done: false,
  later: null,
} as const;

/**
 * Adds what was typed. An open task of that title is used instead of making a second one, and a
 * routine that has a time that day already stands in the timetable, so neither is added twice.
 */
export function addTyped(
  draft: PlanDraft,
  source: PlanSource,
  typed: TypedItem,
): { draft: PlanDraft; note: TypedNote | null } {
  const title = typed.title.trim();
  const routine = routineNamed(title, source, typed.day);
  if (routine) {
    return { draft, note: { kind: 'routine', title: routine.title, from: routine.from } };
  }
  const task = source.openTasks.find((each) => plain(each.title) === plain(title));
  if (task && draftItems(draft).some(({ taskId }) => taskId === task.id)) {
    return { draft, note: { kind: 'already', title: task.title } };
  }
  const item: DraftItem = {
    ...unplacedItem,
    key: `new-${draft.nextKey}`,
    taskId: task?.id ?? null,
    title: task?.title ?? title,
    kind: task ? 'work' : typed.kind,
    length: lengthFor({ title, given: typed.lengthMin, aiGuess: typed.aiGuess }, source.samples),
    startMin: typed.startMin,
    fixed: typed.startMin !== null,
    part: typed.part,
    dueDate: task?.dueDate ?? null,
    offered: false,
    day: typed.day,
  };
  return {
    draft: { ...draft, items: [...draft.items, item], nextKey: draft.nextKey + 1 },
    note: task ? { kind: 'linked', title: task.title } : null,
  };
}

/** Tasks that can still be ticked, and those ticked. What was typed isn't offered. */
export function offeredTasks(
  draft: PlanDraft,
  source: PlanSource,
): { task: Task; ticked: boolean }[] {
  const byTask = new Map(draftItems(draft).map((item) => [item.taskId, item]));
  return source.dueTasks.flatMap((task) => {
    const item = byTask.get(task.id);
    return !item || item.offered ? [{ task, ticked: item !== undefined }] : [];
  });
}

export function tickOffered(
  draft: PlanDraft,
  source: PlanSource,
  task: Task,
  ticked: boolean,
): PlanDraft {
  const others = draft.items.filter((item) => !(item.offered && item.taskId === task.id));
  if (!ticked) return { ...draft, items: others };
  const item: DraftItem = {
    ...unplacedItem,
    key: `task-${task.id}`,
    taskId: task.id,
    title: task.title,
    kind: 'work',
    length: lengthFor({ title: task.title, given: null, aiGuess: null }, source.samples),
    dueDate: task.dueDate,
    offered: true,
    day: null,
  };
  return { ...draft, items: [...others, item] };
}

export const changeItem = (
  draft: PlanDraft,
  key: string,
  change: Partial<Omit<DraftItem, 'key' | 'itemId' | 'taskId'>>,
): PlanDraft => ({
  ...draft,
  items: draft.items.map((item) => (item.key === key ? { ...item, ...change } : item)),
});

export const removeItem = (draft: PlanDraft, key: string): PlanDraft => ({
  ...draft,
  items: draft.items.filter((item) => item.key !== key),
});

export const changeDay = (
  draft: PlanDraft,
  index: number,
  change: Partial<Pick<DraftDay, 'freeHours' | 'hoursFrom' | 'replace'>>,
): PlanDraft => ({
  ...draft,
  days: draft.days.map((day, each) => (each === index ? { ...day, ...change } : day)),
});

/**
 * A clock time as a minute of the plan: after midnight when the free hours run past it and the
 * time is before they start.
 */
export function timeInPlan(time: LocalTime, freeHours: readonly PlanHours[]): number {
  const minute = minuteOfDay(time);
  const first = Math.min(...freeHours.map(({ from }) => from));
  const last = Math.max(...freeHours.map(({ to }) => to));
  return minute < first && minute + DAY_MIN <= last ? minute + DAY_MIN : minute;
}

/** Free hours between two clock times; an end at or before the start is the next morning. */
export function hoursBetween(from: LocalTime, to: LocalTime): PlanHours {
  const start = minuteOfDay(from);
  const end = minuteOfDay(to);
  return { from: start, to: Math.min(MAX_PLAN_MIN, end > start ? end : end + DAY_MIN) };
}
