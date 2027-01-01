import type { PlanItemFields } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCaptureInput } from '../capture';
import { dueRings, loadRings, type Ring } from './rings';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];
const DAY = '2026-11-20';
const ZONE = 'Asia/Kolkata';
/** 09:00 in India. */
const NOW = '2026-11-20T03:30:00.000Z';
let store: Store;

beforeEach(async () => {
  ({ store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() }));
});

const item = (over: Partial<PlanItemFields>): PlanItemFields => ({
  taskId: null,
  title: 'Walk',
  kind: 'break',
  startMin: 600,
  lengthMin: 30,
  fixed: false,
  lengthSource: 'given',
  part: null,
  ...over,
});
const forTask = (taskId: string, startMin: number) =>
  item({ taskId, title: null, kind: 'work', startMin });
const plan = (items: PlanItemFields[], planDate = DAY, notify = true) =>
  store.write(async (tx) => {
    await store.repos.dayPlans.save(tx, { planDate, freeHours: [], items });
    await store.repos.dayPlans.setNotify(tx, planDate, notify);
  });
const newTask = (title: string, rawLogId: string | null = null) =>
  store.write((tx) => store.repos.tasks.create(tx, { title, rawLogId }));
const rings = (over: Partial<Parameters<typeof loadRings>[1]> = {}) =>
  loadRings(store, { after: NOW, timeZone: ZONE, hideNames: false, limit: 50, ...over });

describe('what a device rings for', () => {
  it('rings at each start of a plan that notifies, by the clock on the wall', async () => {
    await plan([item({}), item({ title: 'Read', startMin: 1470 })]);
    await plan([item({ title: 'Quiet' })], '2026-11-21', false);
    expect(await rings()).toMatchObject([
      {
        at: '2026-11-20T04:30:00.000Z',
        until: '2026-11-20T05:00:00.000Z',
        title: 'Walk',
        body: '10:00–10:30. Tap to open your plan.',
        planDate: DAY,
      },
      { at: '2026-11-20T19:00:00.000Z', title: 'Read', planDate: DAY },
    ]);
    const [first] = await rings({ timeZone: 'UTC' });
    expect(first?.at).toBe('2026-11-20T10:00:00.000Z');
  });

  it('still rings after midnight for the plan of the day before', async () => {
    await plan([item({ title: 'Read', startMin: 1470 })]);
    // 00:10 in India on the 21st.
    expect(await rings({ after: '2026-11-20T18:40:00.000Z' })).toHaveLength(1);
  });

  it('leaves out what is done, cancelled or already started', async () => {
    const [done, cancelled] = [await newTask('Done'), await newTask('Cancelled')];
    await plan([item({ startMin: 540 }), forTask(done.id, 600), forTask(cancelled.id, 660)]);
    await store.write((tx) => store.repos.tasks.complete(tx, done.id, DAY));
    await store.write((tx) => store.repos.tasks.cancel(tx, cancelled.id, DAY));
    expect(await rings()).toEqual([]);
  });

  it('never names a private task, and nothing while the app lock is on', async () => {
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(
        tx,
        buildCaptureInput('see the secret doctor !private', {
          source: 'desktop_text',
          capturedTz: ZONE,
        }),
      ),
    );
    const secret = await newTask('Book the secret doctor', log.id);
    await plan([item({}), forTask(secret.id, 660)]);
    const titles = async (hideNames: boolean) =>
      (await rings({ hideNames })).map(({ title }) => title);
    expect(await titles(false)).toEqual(['Walk', 'Next in your plan']);
    expect(await titles(true)).toEqual(['Next in your plan', 'Next in your plan']);
  });

  it('shares one list with task reminders, and rings once when both come together', async () => {
    const [report, call] = [await newTask('Report'), await newTask('Call the bank')];
    await plan([item({}), forTask(report.id, 660)]);
    const remind = (id: string, at: string) =>
      store.write((tx) => store.repos.tasks.setReminder(tx, id, at));
    await remind(report.id, '2026-11-20T05:30:00.000Z');
    await remind(call.id, '2026-11-20T04:00:00.000Z');
    const all = await rings();
    expect(all.map(({ title, planDate }) => [title, planDate])).toEqual([
      ['Call the bank', null],
      ['Walk', DAY],
      ['Report', null],
    ]);
    expect(await rings({ limit: 2 })).toEqual(all.slice(0, 2));
  });
});

describe('what a PC shows when it looks', () => {
  const ring = (key: string, at: string, until: string | null = null): Ring => ({
    key,
    at,
    until,
    title: key,
    body: '',
    planDate: null,
  });

  it('shows what is due, at most an hour late, and no start that is over', () => {
    const now = '2026-11-20T16:00:00.000Z';
    const due = dueRings(
      [
        ring('late', '2026-11-20T14:30:00.000Z'),
        ring('recent', '2026-11-20T15:10:00.000Z'),
        ring('over', '2026-11-20T15:20:00.000Z', '2026-11-20T15:50:00.000Z'),
        ring('on', '2026-11-20T15:40:00.000Z', '2026-11-20T16:10:00.000Z'),
        ring('now', now),
        ring('later', '2026-11-20T16:01:00.000Z'),
      ],
      now,
    );
    expect(due.map(({ key }) => key)).toEqual(['recent', 'on', 'now']);
  });
});
