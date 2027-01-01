import { addDays, type LocalDate } from '@avchetan/shared';
import { moveDraft, type PlanDraft, type PlanSource, startDraft } from './draft';
import { replanDraft } from './replan';
import { applyPlanRequest, type PlanRequest } from './request';
import { planNoteText } from './texts';

/**
 * What *Plan my day* holds while it is open, in both apps (docs/product/day-planner.md#4-where-it-is).
 * Plain values and functions: the page keeps one `PlanPage` and draws it.
 */

export type PlanKind = PlanRequest['kind'];

/** What was read last, and whether it shows as a day plan or as a routine that repeats. */
export type PlanReading = {
  request: PlanRequest;
  shown: PlanKind;
  /** It is in the day plan already, so showing that again must not add it twice. */
  inPlan: boolean;
  /** Counts readings. */
  nr: number;
};

export type PlanPage = {
  chosen: readonly LocalDate[];
  draft: PlanDraft | null;
  /** Read, and put into the draft once its days are loaded. */
  waiting: PlanRequest | null;
  /** What to know about the last reading. */
  notes: readonly string[];
  reading: PlanReading | null;
};

export const openPlanPage = (day: LocalDate): PlanPage => ({
  chosen: [day],
  draft: null,
  waiting: null,
  notes: [],
  reading: null,
});

/** The days planned. One that has passed can't be, also when midnight passes with the page open. */
export function planPageDays({ chosen }: PlanPage, today: LocalDate): readonly LocalDate[] {
  const coming = chosen.filter((each) => each >= today);
  return coming.length > 0 ? coming : [today];
}

/** The draft, when it is for these days. */
export function planPageDraft({ draft }: PlanPage, days: readonly LocalDate[]): PlanDraft | null {
  return draft?.days.map(({ date }) => date).join() === days.join() ? draft : null;
}

/** What the page shows: the schedule's part while there is one, and whether it is in front. */
export function planPageShows(page: PlanPage): { schedule: PlanReading | null; inFront: boolean } {
  const { reading } = page;
  const schedule = reading && reading.request.items.length > 0 ? reading : null;
  return { schedule, inFront: schedule?.shown === 'schedule' };
}

const TODAY_IS_OVER =
  'Today’s free hours are over, so this is for tomorrow. Change the day to plan today.';

/** Today, with no plan yet and no free hours left in it. */
const isOver = ({ days }: PlanDraft, clock: { today: LocalDate; minute: number }) =>
  days.length === 1 &&
  days[0]?.date === clock.today &&
  !days[0].plan &&
  days[0].freeHours.every(({ to }) => to <= clock.minute);

/**
 * The page once `source` is loaded for its days: a draft for them, then what was read put into it.
 * The same page when there is nothing to do. `replanFrom` starts with the plan replanned from that
 * minute; null for any other.
 */
export function settlePlanPage(
  page: PlanPage,
  source: PlanSource,
  replanFrom: number | null,
  /** Today and the minute it is: a page just opened on a day that is over moves on. */
  clock?: { today: LocalDate; minute: number },
): PlanPage {
  const days = source.days.map(({ date }) => date);
  const draft = planPageDraft(page, days);
  if (!draft) {
    if (page.draft) return { ...page, draft: moveDraft(page.draft, source) };
    const started = startDraft(source);
    if (clock && replanFrom === null && !page.waiting && isOver(started, clock)) {
      return { ...page, chosen: [addDays(clock.today, 1)], notes: [TODAY_IS_OVER] };
    }
    return { ...page, draft: replanFrom === null ? started : replanDraft(started, 0, replanFrom) };
  }
  if (!page.waiting) return page;
  const applied = applyPlanRequest(draft, source, page.waiting);
  const notes = [...page.waiting.notes, ...applied.notes.map(planNoteText)];
  return { ...page, draft: applied.draft, notes, waiting: null };
}

function show(page: PlanPage, reading: PlanReading, shown: PlanKind): PlanPage {
  const { request, inPlan } = reading;
  const next = { ...page, reading: { ...reading, shown, inPlan: inPlan || shown === 'day_plan' } };
  if (shown === 'schedule' || inPlan) return next;
  const chosen = request.dates.length > 0 ? request.dates : page.chosen;
  return { ...next, chosen, waiting: request };
}

/** The AI read some words: into the plan, or shown as a routine that repeats. */
export const readIntoPlanPage = (page: PlanPage, request: PlanRequest): PlanPage =>
  show(
    page,
    { request, shown: request.kind, inPlan: false, nr: (page.reading?.nr ?? 0) + 1 },
    request.kind,
  );

/** The other kind of the same words. */
export const showPlanPageAs = (page: PlanPage, kind: PlanKind): PlanPage =>
  page.reading ? show(page, page.reading, kind) : page;
