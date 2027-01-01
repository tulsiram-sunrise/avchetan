import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { collectBriefFacts } from '../analysis/daily-brief';
import { buildCaptureInput } from '../capture';
import { planBriefText } from './plan-brief';

const DAY = '2026-10-26';

describe('the plan in the daily brief', () => {
  it('counts what is done, and names a planned task that wasn’t done once', async () => {
    const { store } = await openTestStore({
      start: `${DAY}T10:00:00.000Z`,
      newId: () => crypto.randomUUID(),
    });
    const { dayPlans, rawLogs, tasks } = store.repos;
    const planned = async () => dayPlans.on(store.db, DAY);
    expect(planBriefText(await planned())).toBeNull();

    await store.write(async (tx) => {
      const input = buildCaptureInput('a day', { source: 'desktop_text', capturedTz: 'UTC' });
      await rawLogs.capture(tx, input);
      const due = await tasks.create(tx, { title: 'Call the bank', dueDate: DAY });
      const later = await tasks.create(tx, { title: 'Report', dueDate: '2026-10-30' });
      const done = await tasks.create(tx, { title: 'Invoice', dueDate: '2026-10-30' });
      const shape = { kind: 'work', lengthMin: 30, fixed: false, part: null } as const;
      const items = [due, later, done].map(({ id }, index) => ({
        ...shape,
        lengthSource: 'given' as const,
        taskId: id,
        title: null,
        startMin: 600 + index * 30,
      }));
      const walk = { ...shape, lengthSource: 'given' as const, taskId: null, title: 'Walk' };
      await dayPlans.save(tx, {
        planDate: DAY,
        freeHours: [],
        items: [...items, { ...walk, startMin: 700 }],
      });
      await tasks.complete(tx, done.id, DAY);
    });

    expect(planBriefText(await planned())).toBe('Your plan: 1 of 4 done.');
    const facts = await collectBriefFacts(store, {
      day: DAY,
      timeZone: 'UTC',
      includePrivate: false,
    });
    expect(facts?.missed.notDone).toEqual(['Call the bank', 'Report']);
    expect(facts?.tasksDone).toEqual(['Invoice']);
  });

  it('keeps a planned task from a private entry away from a cloud model', async () => {
    const { store } = await openTestStore({
      start: `${DAY}T10:00:00.000Z`,
      newId: () => crypto.randomUUID(),
    });
    const { dayPlans, rawLogs, tasks } = store.repos;
    const from = { source: 'desktop_text', capturedTz: 'UTC' } as const;
    await store.write(async (tx) => {
      await rawLogs.capture(tx, buildCaptureInput('a day', from));
      const secret = await rawLogs.capture(tx, buildCaptureInput('pay Zorblax !private', from));
      const { id: taskId } = await tasks.create(tx, { title: 'Pay Zorblax', rawLogId: secret.id });
      const place = { startMin: 600, lengthMin: 30, fixed: false, part: null };
      const item = { taskId, title: null, kind: 'work', lengthSource: 'given', ...place } as const;
      await dayPlans.save(tx, { planDate: DAY, freeHours: [], items: [item] });
    });
    const missed = async (includePrivate: boolean) =>
      (await collectBriefFacts(store, { day: DAY, timeZone: 'UTC', includePrivate }))?.missed;
    expect((await missed(true))?.notDone).toEqual(['Pay Zorblax']);
    expect((await missed(false))?.notDone).toEqual([]);
  });
});
