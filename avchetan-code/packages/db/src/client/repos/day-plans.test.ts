import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { type PlanItemFields, planItemDone, planItemTitle } from './day-plans';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];
const DAY = '2026-10-27';
const freeHours = [{ from: 600, to: 1080 }];

const open = async () =>
  (await openTestStore({ start: '2026-10-26T10:00:00.000Z', newId: () => crypto.randomUUID() }))
    .store;
const walk = (over: Partial<PlanItemFields> = {}): PlanItemFields => ({
  taskId: null,
  title: 'Walk',
  kind: 'break',
  startMin: 600,
  lengthMin: 30,
  fixed: false,
  lengthSource: 'default',
  part: null,
  ...over,
});
const save = (store: Store, items: PlanItemFields[], remove: string[] = []) =>
  store.write((tx) => store.repos.dayPlans.save(tx, { planDate: DAY, freeHours, items, remove }));
const shown = async (store: Store) =>
  (await store.repos.dayPlans.on(store.db, DAY))?.items.map(
    (each) => `${each.item.startMin} ${planItemTitle(each)}${planItemDone(each) ? ' done' : ''}`,
  );
const itemId = async (store: Store, title: string) => {
  const plan = await store.repos.dayPlans.on(store.db, DAY);
  const found = plan?.items.find((each) => planItemTitle(each) === title);
  if (!found) throw new Error(`no ${title}`);
  return found.item.id;
};
const newTask = (store: Store, title: string) =>
  store.write((tx) => store.repos.tasks.create(tx, { title }));

describe('day plans', () => {
  it('keeps items in the order of their times, past midnight too', async () => {
    const store = await open();
    expect(await shown(store)).toBeUndefined();
    await save(store, [walk({ title: 'Read', startMin: 1470 }), walk()]);
    expect(await shown(store)).toEqual(['600 Walk', '1470 Read']);
  });

  it('reads the title and done from the task, and hides one that is gone', async () => {
    const store = await open();
    const task = await newTask(store, 'Report');
    await save(store, [walk({ taskId: task.id, title: null, kind: 'work' })]);
    await store.write((tx) => store.repos.tasks.editByUser(tx, task.id, { title: 'Big report' }));
    await store.write((tx) => store.repos.tasks.complete(tx, task.id, DAY));
    expect(await shown(store)).toEqual(['600 Big report done']);

    await store.write((tx) => store.repos.tasks.cancel(tx, task.id, DAY));
    expect(await shown(store)).toEqual([]);
    await store.write((tx) => store.repos.tasks.reopen(tx, task.id));
    expect(await shown(store)).toEqual(['600 Big report']);
    await store.write((tx) => store.repos.tasks.softDelete(tx, task.id));
    expect(await shown(store)).toEqual([]);
  });

  it('changes only the items named, and keeps a tick', async () => {
    const store = await open();
    await save(store, [walk(), walk({ title: 'Read', startMin: 700 })]);
    const id = await itemId(store, 'Walk');
    await store.write((tx) => store.repos.dayPlans.setDone(tx, id, true));
    const read = await store.write((tx) => store.repos.dayPlans.item(tx, id));
    await save(store, [walk({ id })]);
    // The same again isn't a change, so it can't win over another device's edit.
    expect(await store.write((tx) => store.repos.dayPlans.item(tx, id))).toEqual(read);

    await save(store, [walk({ id, startMin: 800 })]);
    expect(await shown(store)).toEqual(['700 Read', '800 Walk done']);
    await save(store, [], [await itemId(store, 'Read')]);
    expect(await shown(store)).toEqual(['800 Walk done']);
  });

  it('puts a plan back as it was after a save and after a removal', async () => {
    const store = await open();
    const { dayPlans } = store.repos;
    const first = await save(store, [walk(), walk({ title: 'Read', startMin: 700 })]);
    await store.write((tx) => dayPlans.setNotify(tx, DAY, true));
    const id = await itemId(store, 'Walk');
    const changed = await save(
      store,
      [walk({ id, startMin: 900 }), walk({ title: 'Nap', startMin: 1000 })],
      [await itemId(store, 'Read')],
    );
    expect(await shown(store)).toEqual(['900 Walk', '1000 Nap']);
    await store.write((tx) => dayPlans.restore(tx, DAY, changed));
    expect(await shown(store)).toEqual(['600 Walk', '700 Read']);

    const removed = await store.write((tx) => dayPlans.remove(tx, DAY));
    expect(await shown(store)).toBeUndefined();
    await store.write((tx) => dayPlans.restore(tx, DAY, removed));
    expect(await shown(store)).toEqual(['600 Walk', '700 Read']);
    expect((await dayPlans.on(store.db, DAY))?.plan.notify).toBe(true);

    await store.write((tx) => dayPlans.restore(tx, DAY, first));
    expect(await shown(store)).toBeUndefined();
  });

  it('starts empty and quiet when a removed day is planned again', async () => {
    const store = await open();
    const { dayPlans } = store.repos;
    await save(store, [walk()]);
    await store.write((tx) => dayPlans.setNotify(tx, DAY, true));
    await store.write((tx) => dayPlans.remove(tx, DAY));
    await save(store, [walk({ title: 'Read' })]);
    expect(await shown(store)).toEqual(['600 Read']);
    expect((await dayPlans.on(store.db, DAY))?.plan.notify).toBe(false);
  });

  it('refuses what isn’t a plan, and writes nothing', async () => {
    const store = await open();
    const bad: Partial<PlanItemFields>[] = [
      { title: ' ' },
      { title: null },
      { taskId: crypto.randomUUID() },
      { lengthMin: 0 },
      { startMin: -5 },
      { startMin: 2150, lengthMin: 30 },
    ];
    for (const over of bad) {
      await expect(save(store, [walk(), walk(over)])).rejects.toMatchObject({
        code: 'invalid_plan',
      });
    }
    await expect(
      save(store, [walk(), walk({ taskId: crypto.randomUUID(), title: null })]),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await shown(store)).toBeUndefined();
  });

  it('records a corrected length, and leaves done to the task when there is one', async () => {
    const store = await open();
    const { dayPlans } = store.repos;
    const task = await newTask(store, 'Report');
    await save(store, [walk(), walk({ taskId: task.id, title: null, startMin: 700 })]);
    const [walkId, reportId] = [await itemId(store, 'Walk'), await itemId(store, 'Report')];
    const setActual = (minutes: number | null) =>
      store.write((tx) => dayPlans.setActual(tx, walkId, minutes));
    expect(await setActual(45)).toMatchObject({ actualMin: 45, lengthMin: 30 });
    expect(await setActual(null)).toMatchObject({ actualMin: null });
    await expect(setActual(0)).rejects.toMatchObject({ code: 'invalid_plan' });
    await expect(store.write((tx) => dayPlans.setDone(tx, reportId, true))).rejects.toMatchObject({
      code: 'invalid_plan',
    });
  });
});
