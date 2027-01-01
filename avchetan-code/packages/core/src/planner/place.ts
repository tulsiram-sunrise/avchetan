import { type DayPart, MAX_PLAN_MIN, type PlanHours } from '@avchetan/db';
import { joinHours } from './day-hours';
import { roundUp } from './minutes';

/**
 * Puts items into a day (docs/product/day-planner.md#placing, ADR-0046). Plain code: the same
 * input always gives the same plan, and nothing it places overlaps anything.
 */

export const DEFAULT_BREAK_MIN = 10;
/** An item this long is followed by a break. */
export const BREAK_AFTER_MIN = 60;

const PART_HOURS: Record<DayPart, PlanHours> = {
  morning: { from: 6 * 60, to: 12 * 60 },
  afternoon: { from: 12 * 60, to: 17 * 60 },
  evening: { from: 17 * 60, to: 22 * 60 },
};

export type PlaceItem = {
  key: string;
  lengthMin: number;
  /** A time the person set; the item goes there whatever else is there. */
  fixedStart: number | null;
  part: DayPart | null;
  /** A task that is overdue or due by the day: placed before the rest. */
  due: boolean;
  /** An offered task that was ticked: it never pushes out something typed. */
  offered: boolean;
};

export type PlaceDay = {
  freeHours: readonly PlanHours[];
  /** Routines nothing may be placed in. */
  blocked: readonly PlanHours[];
  /** Nothing that isn't fixed starts before this: now, when the plan is for today. */
  earliest: number;
  /** 0 turns breaks off. */
  breakMin: number;
};

export type Placed = { key: string; startMin: number };
export type PlacedDay = {
  /** In the order of their times. */
  placed: Placed[];
  /** What didn't fit, in the order given. */
  unplaced: string[];
  /** Fixed items that overlap another fixed item or a blocking routine. */
  overlapping: string[];
};

/** Time that is taken, and how long after it the next item should wait. */
type Busy = PlanHours & { key: string | null; rest: number };

const overlaps = (a: PlanHours, b: PlanHours) => a.from < b.to && b.from < a.to;

/**
 * The free hours an item may go in. An evening item may go on until 22:00 even when your free
 * hours end before it, but not before you are free that evening.
 */
function hoursFor(part: DayPart | null, freeHours: readonly PlanHours[]): PlanHours[] {
  const free = joinHours(freeHours);
  if (part === null) return free;
  const within = PART_HOURS[part];
  const cut = free
    .map(({ from, to }) => ({ from: Math.max(from, within.from), to: Math.min(to, within.to) }))
    .filter(({ from, to }) => from < to);
  return part === 'evening' ? [{ from: cut[0]?.from ?? within.from, to: within.to }] : cut;
}

/** The first start in `hours` where the whole item fits, or null. */
function firstGap(
  item: PlaceItem,
  hours: readonly PlanHours[],
  busy: readonly Busy[],
  earliest: number,
  breakMin: number,
): number | null {
  const free = (each: Busy) => each.to + (breakMin > 0 ? each.rest : 0);
  const ownRest = item.lengthMin >= BREAK_AFTER_MIN ? breakMin : 0;
  for (const { from, to } of hours) {
    let start = roundUp(Math.max(from, earliest));
    while (start + item.lengthMin <= to) {
      const end = start + item.lengthMin;
      // Breaks are between items: none is needed before a routine.
      const inTheWay = busy.filter(
        (each) => start < free(each) && end + (each.key === null ? 0 : ownRest) > each.from,
      );
      if (inTheWay.length === 0) return start;
      start = roundUp(Math.max(...inTheWay.map(free)));
    }
  }
  return null;
}

function arrange(day: PlaceDay, items: readonly PlaceItem[]): Map<string, number> {
  const starts = new Map<string, number>();
  const busy: Busy[] = day.blocked.map(({ from, to }) => ({ from, to, key: null, rest: 0 }));
  const put = (item: PlaceItem, startMin: number) => {
    starts.set(item.key, startMin);
    const rest = item.lengthMin >= BREAK_AFTER_MIN ? day.breakMin : 0;
    busy.push({ from: startMin, to: startMin + item.lengthMin, key: item.key, rest });
  };
  const loose: PlaceItem[] = [];
  for (const item of items) {
    if (item.fixedStart === null) loose.push(item);
    else if (item.fixedStart + item.lengthMin <= MAX_PLAN_MIN) put(item, item.fixedStart);
  }
  for (const item of [...loose.filter(({ due }) => due), ...loose.filter(({ due }) => !due)]) {
    const hours = hoursFor(item.part, day.freeHours);
    // A break gives way when the item wouldn't fit otherwise.
    const start =
      firstGap(item, hours, busy, day.earliest, day.breakMin) ??
      firstGap(item, hours, busy, day.earliest, 0);
    if (start !== null) put(item, start);
  }
  return starts;
}

/** Everything typed, then each ticked task that fits without costing one already in. */
function arrangeWithOffered(day: PlaceDay, items: readonly PlaceItem[]): Map<string, number> {
  const kept = new Set(items.filter(({ offered }) => !offered).map(({ key }) => key));
  let starts = arrange(
    day,
    items.filter(({ key }) => kept.has(key)),
  );
  for (const { key } of items.filter(({ offered }) => offered)) {
    const tried = arrange(
      day,
      items.filter((item) => kept.has(item.key) || item.key === key),
    );
    if (!tried.has(key) || [...starts.keys()].some((each) => !tried.has(each))) continue;
    kept.add(key);
    starts = tried;
  }
  return starts;
}

export function placeDay(day: PlaceDay, items: readonly PlaceItem[]): PlacedDay {
  const starts = arrangeWithOffered(day, items);
  const placed = [...starts].map(([key, startMin]) => ({ key, startMin }));
  const hoursOf = ({ key, lengthMin }: PlaceItem): PlanHours => {
    const from = starts.get(key) ?? 0;
    return { from, to: from + lengthMin };
  };
  const fixed = items.filter((item) => item.fixedStart !== null && starts.has(item.key));
  const overlapping = fixed.filter((item) => {
    const others = fixed.filter(({ key }) => key !== item.key).map(hoursOf);
    return [...others, ...day.blocked].some((each) => overlaps(each, hoursOf(item)));
  });
  return {
    placed: placed.sort((a, b) => a.startMin - b.startMin),
    unplaced: items.filter(({ key }) => !starts.has(key)).map(({ key }) => key),
    overlapping: overlapping.map(({ key }) => key),
  };
}

/**
 * Places items over the days asked for. An item with a `day` stays on it; the others go on the
 * first day with room. What fits nowhere is listed with the last day it could have gone on.
 */
export function placeDays(
  days: readonly PlaceDay[],
  items: readonly (PlaceItem & { day: number | null })[],
): PlacedDay[] {
  let waiting = items.filter(({ day }) => day === null);
  return days.map((each, index) => {
    const here = items.filter((item) => item.day === index || waiting.includes(item));
    const result = placeDay(each, here);
    if (index === days.length - 1) return result;
    waiting = waiting.filter(({ key }) => result.unplaced.includes(key));
    const moving = new Set(waiting.map(({ key }) => key));
    return { ...result, unplaced: result.unplaced.filter((key) => !moving.has(key)) };
  });
}
