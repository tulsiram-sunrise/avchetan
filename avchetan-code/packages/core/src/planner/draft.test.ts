import { planItemDone, planItemTitle } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { planSourceQuery } from '../queries/day-plan';
import { runWrite, type WriteContext } from '../writes/actions';
import {
  addTyped,
  changeDay,
  changeItem,
  hoursBetween,
  moveDraft,
  offeredTasks,
  type PlanDraft,
  type PlanSource,
  removeItem,
  startDraft,
  type TypedItem,
  tickOffered,
  timeInPlan,
} from './draft';
import { canMove, draftToSave, moveItem, viewDraft } from './draft-view';
import { planTime } from './minutes';
import { planSpan, planTimetable } from './timetable';

const DAY = '2026-10-27';
const NEXT = '2026-10-28';
const at = (time: string) => timeInPlan(time, [{ from: 0, to: 1440 }]);
const typed = (title: string, over: Partial<TypedItem> = {}): TypedItem => ({
  title,
  lengthMin: 60,
  aiGuess: null,
  startMin: null,
  part: null,
  kind: 'work',
  day: 0,
  ...over,
});

async function setup() {
  const { store } = await openTestStore({ newId: () => crypto.randomUUID() });
  const write: WriteContext = { store, today: () => DAY, textSource: 'desktop_text' };
  const source = (...dates: string[]) =>
    planSourceQuery(store, dates.length ? dates : [DAY]).queryFn();
  const routine = (title: string, windowStart: string, windowEnd: string, holdsTasks = false) =>
    store.write((tx) =>
      store.repos.routines.create(tx, {
        title,
        kind: 'assumed',
        repeatRule: { freq: 'daily', start: '2026-10-01' },
        windowStart,
        windowEnd,
        holdsTasks,
      }),
    );
  const task = (title: string, dueDate: string | null) =>
    store.write((tx) => store.repos.tasks.create(tx, { title, dueDate }));
  const save = async (draft: PlanDraft, from: PlanSource) => {
    const args = draftToSave(viewDraft(draft, from, [0]));
    if (!args) throw new Error('nothing to save');
    return runWrite(write, 'plan.save', args);
  };
  const saved = async () =>
    ((await store.repos.dayPlans.on(store.db, DAY))?.items ?? []).map(
      (each) => `${planTime(each.item.startMin)} ${planItemTitle(each)}`,
    );
  return { store, write, source, routine, task, save, saved };
}

const add = (draft: PlanDraft, source: PlanSource, ...items: TypedItem[]) =>
  items.reduce((each, item) => addTyped(each, source, item).draft, draft);

const shown = (draft: PlanDraft, source: PlanSource, now = 0) => {
  const day = viewDraft(draft, source, [now]).days[0];
  return {
    rows: day?.rows.map(
      (row) =>
        `${planTime(row.from)} ${row.kind === 'item' ? row.item.title : `(${row.title})`}${
          row.kind === 'item' && row.overlaps ? ' overlaps' : ''
        }`,
    ),
    unplaced: day?.unplaced.map(({ title }) => title),
  };
};

describe('a draft plan', () => {
  it('places what was typed around the day’s routines, and nights aren’t rows', async () => {
    const { source, routine } = await setup();
    await routine('Work hours', '10:00', '18:00', true);
    await routine('Lunch', '13:00', '14:00');
    await routine('Sleep', '23:00', '07:00');
    const from = await source();
    const draft = add(startDraft(from), from, typed('Report', { lengthMin: 150 }), typed('Slides'));
    expect(draft.days[0]?.hoursFrom).toBe('routines');
    expect(shown(draft, from).rows).toEqual(['10:00 Report', '13:00 (Lunch)', '14:00 Slides']);
    // Nothing goes in the hours that have passed.
    expect(shown(draft, from, at('15:02')).rows).toEqual(['13:00 (Lunch)', '15:05 Report']);
  });

  it('uses an open task of that name, and adds no task or routine twice', async () => {
    const { source, routine, task } = await setup();
    await routine('Gym', '17:00', '18:00');
    await task('Call the bank', null);
    const from = await source();
    const first = addTyped(startDraft(from), from, typed('call the  bank'));
    expect(first.note).toEqual({ kind: 'linked', title: 'Call the bank' });
    expect(first.draft.items[0]?.taskId).not.toBeNull();
    const again = addTyped(first.draft, from, typed('Call the bank'));
    expect(again.note?.kind).toBe('already');
    const gym = addTyped(first.draft, from, typed('gym'));
    expect(gym.note).toEqual({ kind: 'routine', title: 'Gym', from: at('17:00') });
    expect(gym.draft.items).toHaveLength(1);
  });

  it('offers what is due, and a ticked task never pushes out something typed', async () => {
    const { source, task } = await setup();
    const garage = await task('Clean the garage', DAY);
    await task('Not yet', NEXT);
    const from = await source();
    let draft = changeDay(startDraft(from), 0, { freeHours: [hoursBetween('10:00', '10:45')] });
    draft = add(draft, from, typed('Report', { lengthMin: 45 }));
    expect(offeredTasks(draft, from).map(({ task: { title } }) => title)).toEqual([garage.title]);
    draft = tickOffered(draft, from, garage, true);
    expect(offeredTasks(draft, from)[0]?.ticked).toBe(true);
    expect(shown(draft, from)).toEqual({ rows: ['10:00 Report'], unplaced: ['Clean the garage'] });
    expect(tickOffered(draft, from, garage, false).items).toHaveLength(1);
  });

  it('moves an item up and down, and the rest goes around them', async () => {
    const { source } = await setup();
    const from = await source();
    const draft = add(
      startDraft(from),
      from,
      typed('A'),
      typed('B', { lengthMin: 30 }),
      typed('C', { lengthMin: 30 }),
    );
    expect(shown(draft, from).rows).toEqual(['09:00 A', '10:10 B', '10:40 C']);
    const up = moveItem(draft, from, [0], 0, 'new-2', -1);
    expect(shown(up, from).rows).toEqual(['09:00 B', '09:30 A', '10:40 C']);
    expect(shown(moveItem(up, from, [0], 0, 'new-2', 1), from).rows).toEqual([
      '09:00 A',
      '10:10 B',
      '10:40 C',
    ]);
    const placed = viewDraft(up, from, [0]).days[0]?.placed ?? [];
    expect([canMove(placed, 'new-2', -1), canMove(placed, 'new-2', 1)]).toEqual([false, true]);
    // Nothing takes the place of an item whose time was set.
    const set = changeItem(draft, 'new-1', { startMin: at('09:00'), fixed: true });
    expect(moveItem(set, from, [0], 0, 'new-2', -1)).toBe(set);
  });

  it('marks two set times that overlap and leaves them there', async () => {
    const { source } = await setup();
    const from = await source();
    const draft = add(
      startDraft(from),
      from,
      typed('Call', { startMin: at('20:00') }),
      typed('Film', { startMin: at('20:30') }),
    );
    expect(shown(draft, from).rows).toEqual(['20:00 Call overlaps', '20:30 Film overlaps']);
  });

  it('keeps new items when the day changes, and hours that were set', async () => {
    const { source, task, save } = await setup();
    await task('Report', DAY);
    const from = await source();
    let draft = changeDay(startDraft(from), 0, {
      freeHours: [hoursBetween('12:00', '20:00')],
      hoursFrom: 'given',
    });
    draft = moveItem(add(draft, from, typed('Report'), typed('Walk')), from, [0], 0, 'new-2', -1);
    const next = await source(NEXT);
    const moved = moveDraft(draft, next);
    expect(shown(moved, next).rows).toEqual(['12:00 Report', '13:10 Walk']);
    // A day that has the task in its plan doesn't get it twice, and has its own hours.
    await save(add(startDraft(from), from, typed('Report')), from);
    const again = await source();
    expect(shown(moveDraft(moved, again), again).rows).toEqual(['09:00 Report', '10:10 Walk']);
  });
});

describe('saving a draft', () => {
  it('makes tasks for new work only, and adds to a plan without touching the rest', async () => {
    const { store, source, save, saved } = await setup();
    const from = await source();
    await save(
      add(startDraft(from), from, typed('Report'), typed('Walk', { kind: 'break' })),
      from,
    );
    expect(await saved()).toEqual(['09:00 Report', '10:10 Walk']);
    expect((await store.queries.openTasks(store.db)).map(({ title }) => title)).toEqual(['Report']);

    const again = await source();
    const draft = startDraft(again);
    expect(draftToSave(viewDraft(draft, again, [0]))).toBeNull();
    const args = draftToSave(viewDraft(add(draft, again, typed('Read')), again, [0]));
    expect(args?.days[0]?.items).toHaveLength(1);
    await save(add(draft, again, typed('Read')), again);
    expect(await saved()).toEqual(['09:00 Report', '10:10 Walk', '11:20 Read']);
  });

  it('replaces a plan but keeps what is done', async () => {
    const { store, write, source, save, saved } = await setup();
    const from = await source();
    await save(add(startDraft(from), from, typed('Report'), typed('Slides')), from);
    const plan = await store.repos.dayPlans.on(store.db, DAY);
    await runWrite(write, 'planItem.setDone', { id: plan?.items[0]?.item.id ?? '', done: true });

    const again = await source();
    const draft = changeDay(startDraft(again), 0, { replace: true });
    // With nothing new, only what is done stays.
    expect(draftToSave(viewDraft(draft, again, [0]))?.days[0]).toMatchObject({
      items: [],
      remove: [plan?.items[1]?.item.id],
    });
    const undo = await save(add(draft, again, typed('Read')), again);
    expect(await saved()).toEqual(['09:00 Report', '09:00 Read']);
    await runWrite(write, 'plan.undo', undo);
    expect(await saved()).toEqual(['09:00 Report', '10:10 Slides']);
    const items = (await store.repos.dayPlans.on(store.db, DAY))?.items ?? [];
    expect(items.map(planItemDone)).toEqual([true, false]);
  });

  it('has a task once when a plan is replaced and then kept after all', async () => {
    const { source, save } = await setup();
    const from = await source();
    await save(add(startDraft(from), from, typed('Report')), from);
    const again = await source();
    const replaced = changeDay(startDraft(again), 0, { replace: true });
    const draft = add(replaced, again, typed('Report', { lengthMin: 30 }));
    expect(shown(draft, again).rows).toEqual(['09:00 Report']);
    expect(shown(changeDay(draft, 0, { replace: false }), again).rows).toEqual(['09:00 Report']);
  });

  it('removes an item, and moves one to another day as a task due then', async () => {
    const { store, source, save, saved } = await setup();
    const from = await source();
    await save(add(startDraft(from), from, typed('Report'), typed('Slides'), typed('Gym')), from);
    const again = await source();
    const [report, slides] = startDraft(again).items;
    let draft = removeItem(startDraft(again), report?.key ?? '');
    draft = changeItem(draft, slides?.key ?? '', { later: NEXT });
    await save(draft, again);
    expect(await saved()).toEqual(['11:20 Gym']);
    const due = (await store.queries.openTasks(store.db)).map((t) => `${t.title} ${t.dueDate}`);
    expect(due).toEqual([`Report ${DAY}`, `Gym ${DAY}`, `Slides ${NEXT}`]);
  });
});

describe('times in a plan', () => {
  it('reads a time before the free hours as after midnight only when they run past it', () => {
    const evening = [hoursBetween('20:00', '02:00')];
    expect(evening).toEqual([{ from: 1200, to: 1560 }]);
    expect(timeInPlan('01:00', evening)).toBe(1500);
    expect(timeInPlan('01:00', [hoursBetween('09:00', '17:00')])).toBe(60);
    expect(timeInPlan('08:00', evening)).toBe(480);
    expect(planSpan({ from: 1500, to: 1530 })).toBe('01:00–01:30 (next day)');
  });

  it('marks the item that is on now in a saved plan', async () => {
    const { store, source, save } = await setup();
    const from = await source();
    await save(add(startDraft(from), from, typed('Report'), typed('Slides')), from);
    const plan = await store.repos.dayPlans.on(store.db, DAY);
    const rows = plan ? planTimetable(plan, [], at('10:30')) : [];
    expect(rows.map(({ current }) => current)).toEqual([false, true]);
  });
});
