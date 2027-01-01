import type { PlanReply, PlanReplyItem } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { type PlanSource, startDraft } from './draft';
import { viewDraft } from './draft-view';
import { planTime } from './minutes';
import { applyPlanRequest, planRequest } from './request';

/** A Wednesday. */
const TODAY = '2026-10-28';
const item = (title: string, over: Partial<PlanReplyItem> = {}): PlanReplyItem => ({
  title,
  minutes: 0,
  guess: 0,
  at: '',
  until: '',
  part: 'none',
  day: '',
  kind: 'work',
  weekdays: [],
  hours: 'none',
  ...over,
});
const reply = (over: Partial<PlanReply> = {}): PlanReply => ({
  kind: 'day_plan',
  days: [],
  free: [],
  items: [],
  ...over,
});
const source = (...dates: string[]): PlanSource => ({
  days: dates.map((date) => ({ date, hours: { blocked: [], holding: [] }, plan: null })),
  openTasks: [],
  dueTasks: [],
  samples: [],
  breakMin: 10,
});
const planned = (read: PlanReply) => {
  const request = planRequest(read, TODAY);
  const from = source(...(request.dates.length > 0 ? request.dates : [TODAY]));
  const { draft } = applyPlanRequest(startDraft(from), from, request);
  return viewDraft(
    draft,
    from,
    from.days.map(() => 0),
  ).days.map(({ day, placed, unplaced }) => ({
    date: day.date,
    rows: placed.map(
      ({ item: each, startMin }) =>
        `${planTime(startMin)} ${each.title} ${each.length.lengthMin} ${each.length.lengthSource}`,
    ),
    unplaced: unplaced.map(({ title }) => title),
  }));
};

describe('what the AI read for a plan', () => {
  it('becomes a plan for the day named, with guessed lengths marked', () => {
    const read = reply({
      days: ['tomorrow'],
      free: [{ from: '10:00', to: '18:00' }],
      items: [
        item('report', { minutes: 120, guess: 90 }),
        item('gym', { guess: 62 }),
        item('call Mum', { at: '20:00' }),
      ],
    });
    expect(planned(read)).toEqual([
      {
        date: '2026-10-29',
        rows: ['10:00 report 120 given', '12:10 gym 60 ai', '20:00 call Mum 30 default'],
        unplaced: [],
      },
    ]);
  });

  it('keeps an item to its day, and puts the others on the first with room', () => {
    const read = reply({
      days: ['friday', 'thursday'],
      free: [{ from: '10:00', to: '11:00' }],
      items: [
        item('visit', { day: 'friday', minutes: 30 }),
        item('clean', { minutes: 60 }),
        item('gift', { minutes: 30 }),
      ],
    });
    expect(planned(read)).toEqual([
      { date: '2026-10-29', rows: ['10:00 clean 60 given'], unplaced: [] },
      { date: '2026-10-30', rows: ['10:00 visit 30 given', '10:30 gift 30 given'], unplaced: [] },
    ]);
  });

  it('turns day names into dates from today on, three at most', () => {
    const dates = (...days: string[]) => planRequest(reply({ days }), TODAY);
    expect(dates('wednesday', 'tuesday').dates).toEqual([TODAY, '2026-11-03']);
    expect(dates('today', '2026-10-28').dates).toEqual([TODAY]);
    const past = dates('2026-10-27');
    expect(past.dates).toEqual([]);
    expect(past.notes).toHaveLength(1);
    const many = dates('monday', 'tuesday', 'thursday', 'friday');
    expect(many.dates).toEqual(['2026-10-29', '2026-10-30', '2026-11-02']);
    expect(many.notes).toHaveLength(1);
  });

  it('reads 10 to 6 as until the evening, but leaves a late night', () => {
    const free = (from: string, to: string) =>
      planRequest(reply({ free: [{ from, to }] }), TODAY).freeHours[0];
    expect(free('10:00', '06:00')).toEqual({ from: 600, to: 1080 });
    expect(free('20:00', '02:00')).toEqual({ from: 1200, to: 1560 });
  });
});
