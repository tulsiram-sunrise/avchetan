import type { PlanReply, PlanReplyItem } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { addTyped, type PlanSource } from './draft';
import {
  openPlanPage,
  type PlanPage,
  planPageDays,
  planPageDraft,
  planPageShows,
  readIntoPlanPage,
  settlePlanPage,
  showPlanPageAs,
} from './page';
import { planRequest } from './request';
import { readMinutes, readTime } from './texts';

const TODAY = '2026-10-28';
const source = (...dates: readonly string[]): PlanSource => ({
  days: dates.map((date) => ({ date, hours: { blocked: [], holding: [] }, plan: null })),
  openTasks: [],
  dueTasks: [],
  samples: [],
  breakMin: 10,
});
/** As the page does after each change: loads its days and settles until nothing changes. */
function settle(page: PlanPage): PlanPage {
  const next = settlePlanPage(page, source(...planPageDays(page, TODAY)), null);
  return next === page ? page : settle(next);
}
const read = (kind: PlanReply['kind'], title: string, days: string[] = []) => {
  const item: PlanReplyItem = {
    title,
    minutes: 30,
    guess: 30,
    at: '',
    until: '',
    part: 'none',
    day: '',
    weekdays: [],
    kind: 'work',
    hours: 'none',
  };
  return planRequest({ kind, days, free: [], items: [item] }, TODAY);
};
const titles = (page: PlanPage) => page.draft?.items.map(({ title }) => title);

describe('opening Plan my day late', () => {
  const open = (minute: number, page = openPlanPage(TODAY)) =>
    settlePlanPage(page, source(TODAY), null, { today: TODAY, minute });

  it('moves on to tomorrow once today’s free hours are over, and says so', () => {
    const page = open(23 * 60 + 30);
    expect(page.chosen).toEqual(['2026-10-29']);
    expect(page.notes[0]).toContain('for tomorrow');
  });

  it('stays on today while there are free hours, and when today is picked after that', () => {
    expect(open(12 * 60).chosen).toEqual([TODAY]);
    const tomorrow = settlePlanPage(open(23 * 60), source('2026-10-29'), null, {
      today: TODAY,
      minute: 23 * 60,
    });
    expect(open(23 * 60, { ...tomorrow, chosen: [TODAY] }).chosen).toEqual([TODAY]);
  });
});

describe('Plan my day while it is open', () => {
  it('moves what was typed along with the days read from the words', () => {
    let page = settle(openPlanPage(TODAY));
    const draft = planPageDraft(page, [TODAY]);
    if (!draft) throw new Error('no draft');
    const typed = {
      title: 'gym',
      lengthMin: 60,
      aiGuess: null,
      startMin: null,
      part: null,
      kind: 'work' as const,
      day: 0,
    };
    page = { ...page, draft: addTyped(draft, source(TODAY), typed).draft };
    page = settle(readIntoPlanPage(page, read('day_plan', 'report', ['tomorrow'])));
    expect(planPageDays(page, TODAY)).toEqual(['2026-10-29']);
    expect(titles(page)).toEqual(['gym', 'report']);
    expect(page.waiting).toBeNull();
  });

  it('shows the same words as the other kind without adding them twice', () => {
    let page = settle(readIntoPlanPage(openPlanPage(TODAY), read('schedule', 'gym')));
    expect(page.reading).toMatchObject({ shown: 'schedule', inPlan: false });
    expect(titles(page)).toEqual([]);
    expect(planPageShows(page)).toMatchObject({ schedule: { nr: 1 }, inFront: true });
    for (const kind of ['day_plan', 'schedule', 'day_plan'] as const) {
      page = settle(showPlanPageAs(page, kind));
      expect(planPageShows(page).inFront).toBe(kind === 'schedule');
      expect(titles(page)).toEqual(['gym']);
    }
  });

  it('never plans a day that has passed', () => {
    expect(planPageDays(openPlanPage('2026-10-27'), TODAY)).toEqual([TODAY]);
  });
});

describe('typed times and lengths', () => {
  it('reads a time in the ways people type it', () => {
    const typed = ['9', '9:30', '09.30', '930', '1745', '17 45', '24:00', '9:3', '', 'noon'];
    expect(typed.map(readTime)).toEqual([
      '09:00',
      '09:30',
      '09:30',
      '09:30',
      '17:45',
      '17:45',
      null,
      null,
      null,
      null,
    ]);
  });

  it('reads minutes from 1 to a day', () => {
    expect(['45', ' 90 ', '', '0', '1441', 'x'].map(readMinutes)).toEqual([
      45,
      90,
      null,
      null,
      null,
      null,
    ]);
  });
});
