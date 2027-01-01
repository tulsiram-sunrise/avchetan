import { planItemDone, planItemTitle } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteArgs, type WriteContext } from './actions';

const DAY = '2026-10-27';
const placed = {
  startMin: 600,
  lengthMin: 60,
  fixed: false,
  lengthSource: 'given' as const,
  part: null,
};

async function setup() {
  const { store } = await openTestStore({ newId: () => crypto.randomUUID() });
  const write: WriteContext = { store, today: () => DAY, textSource: 'desktop_text' };
  const save = (items: WriteArgs<'plan.save'>['days'][number]['items']) =>
    runWrite(write, 'plan.save', {
      days: [{ planDate: DAY, freeHours: [{ from: 600, to: 1080 }], items }],
    });
  const items = async () => (await store.repos.dayPlans.on(store.db, DAY))?.items;
  const tasks = () => store.queries.openTasks(store.db);
  return { store, write, save, items, tasks };
}

describe('saving a plan', () => {
  it('makes new work a task due that day, and one undo takes back both', async () => {
    const { write, save, items, tasks } = await setup();
    const saved = await save([
      { newTask: true, title: 'Report', ...placed },
      { taskId: null, title: 'Lunch', kind: 'break', ...placed, startMin: 780 },
    ]);
    expect((await items())?.map(planItemTitle)).toEqual(['Report', 'Lunch']);
    expect(await tasks()).toMatchObject([{ title: 'Report', dueDate: DAY }]);

    await runWrite(write, 'plan.undo', saved);
    expect(await items()).toBeUndefined();
    expect(await tasks()).toEqual([]);
  });

  it('makes no task when an item can’t be saved', async () => {
    const { save, items, tasks } = await setup();
    await expect(
      save([
        { newTask: true, title: 'Report', ...placed },
        { newTask: true, title: 'Too late', ...placed, startMin: 5000 },
      ]),
    ).rejects.toMatchObject({ code: 'invalid_plan' });
    expect(await items()).toBeUndefined();
    expect(await tasks()).toEqual([]);
  });

  it('saves several days and what goes to another day, and one undo takes all of it back', async () => {
    const { store, write, tasks } = await setup();
    const garage = await store.write((tx) =>
      store.repos.tasks.create(tx, { title: 'Clean the garage', dueDate: DAY }),
    );
    const next = '2026-10-28';
    const day = (planDate: string, title: string) => ({
      planDate,
      freeHours: [{ from: 600, to: 1080 }],
      items: [{ newTask: true as const, title, ...placed }],
    });
    const saved = await runWrite(write, 'plan.save', {
      days: [day(DAY, 'Report'), day(next, 'Slides')],
      later: [
        { taskId: garage.id, title: garage.title, dueDate: '2026-10-30' },
        { taskId: null, title: 'Call the bank', dueDate: '2026-10-29' },
      ],
    });
    const due = async () => (await tasks()).map(({ title, dueDate }) => `${title} ${dueDate}`);
    expect(await due()).toEqual([
      `Report ${DAY}`,
      `Slides ${next}`,
      'Call the bank 2026-10-29',
      'Clean the garage 2026-10-30',
    ]);
    await runWrite(write, 'plan.undo', saved);
    expect(await due()).toEqual([`Clean the garage ${DAY}`]);
    expect(await store.repos.dayPlans.on(store.db, next)).toBeNull();
  });

  it('finishes the task with the item, and keeps both tasks when the plan goes', async () => {
    const { write, save, items, tasks } = await setup();
    await save([
      { newTask: true, title: 'Report', ...placed },
      { taskId: null, title: 'Walk', kind: 'break', ...placed, startMin: 780 },
    ]);
    const done = async () => (await items())?.map(planItemDone);
    const ids = (await items())?.map(({ item }) => item.id) ?? [];
    for (const id of ids) await runWrite(write, 'planItem.setDone', { id, done: true });
    expect(await done()).toEqual([true, true]);
    expect(await tasks()).toEqual([]);
    for (const id of ids) await runWrite(write, 'planItem.setDone', { id, done: false });
    expect(await done()).toEqual([false, false]);

    await runWrite(write, 'plan.remove', { planDate: DAY });
    expect(await items()).toBeUndefined();
    expect(await tasks()).toMatchObject([{ title: 'Report' }]);
  });
});
