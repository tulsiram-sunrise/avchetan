import { describe, expect, it } from 'vitest';
import type { DraftItem, PlanDraft, PlanSource } from './draft';
import { draftToSave, viewDraft } from './draft-view';
import { planTime } from './minutes';
import { replanDraft } from './replan';

const DAY = '2026-10-27';
const item = (
  key: string,
  startMin: number,
  lengthMin: number,
  over: Partial<DraftItem> = {},
): DraftItem => ({
  key,
  itemId: key,
  taskId: null,
  title: key,
  kind: 'break',
  length: { lengthMin, lengthSource: 'given' },
  startMin,
  fixed: false,
  part: null,
  dueDate: null,
  offered: false,
  keepsOrder: false,
  day: 0,
  done: false,
  later: null,
  ...over,
});

function replanned(now: number, items: DraftItem[]) {
  const freeHours = [{ from: 540, to: 1020 }];
  const plan = {
    plan: { freeHours },
    items: items.map(({ key }) => ({ item: { id: key }, task: null })),
  } as never;
  const day = { date: DAY, freeHours, hoursFrom: 'given' as const, plan, replace: false };
  const draft: PlanDraft = replanDraft({ days: [day], items, nextKey: 1 }, 0, now);
  const source: PlanSource = {
    days: [{ date: DAY, hours: { blocked: [], holding: [] }, plan }],
    openTasks: [],
    dueTasks: [],
    samples: [],
    breakMin: 0,
  };
  const view = viewDraft(draft, source, [now]);
  return { draft, view, save: draftToSave(view) };
}

describe('replanning from now', () => {
  it('moves what was missed, and keeps what is running, fixed or for the evening', () => {
    const { view, save } = replanned(11 * 60 + 30, [
      item('done', 540, 60, { done: true }),
      item('missed', 545, 60),
      item('missed fixed', 600, 30, { fixed: true }),
      item('running', 660, 60),
      item('too long', 720, 300),
      // Due that day, as every new task is, but it keeps its place in the order.
      item('last', 800, 30, { dueDate: DAY }),
      item('fixed', 840, 30, { fixed: true }),
      item('evening', 1080, 60, { part: 'evening' }),
    ]);
    const placed = view.days[0]?.placed ?? [];
    expect(placed.map((each) => `${planTime(each.startMin)} ${each.item.key}`)).toEqual([
      '11:00 running',
      '12:00 missed',
      '13:00 missed fixed',
      '13:30 last',
      '14:00 fixed',
      '17:00 evening',
    ]);
    expect(view.days[0]?.unplaced.map(({ key }) => key)).toEqual(['too long']);
    // What doesn't fit leaves the plan, and the done item isn't touched.
    expect(save?.days[0]?.remove).toEqual(['too long']);
  });

  it('can save a day whose hours are over when something is done or goes to another day', () => {
    const late = 20 * 60;
    const left = item('left', 600, 60);
    expect(replanned(late, [left]).save).toBeNull();
    expect(replanned(late, [item('done', 540, 60, { done: true }), left]).save).toMatchObject({
      days: [{ items: [], remove: ['left'] }],
    });
    expect(replanned(late, [{ ...left, later: '2026-10-28' }]).save).toMatchObject({
      days: [{ items: [], remove: ['left'] }],
      later: [{ title: 'left', dueDate: '2026-10-28' }],
    });
  });
});
