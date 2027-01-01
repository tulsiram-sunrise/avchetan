import { type ClientStore, starterRoutineId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { PlanReply, PlanReplyItem } from '@avchetan/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { scheduleSourceQuery } from '../queries/day-plan';
import { describeRoutine } from '../routines/describe';
import { runWrite, type WriteContext } from '../writes/actions';
import { scheduleUndoSchema } from '../writes/schedule-actions';
import { planRequest } from './request';
import { editLine, type ScheduleDraft, startSchedule, tickLine } from './schedule';
import { scheduleToSave, viewSchedule } from './schedule-view';

/** A Wednesday. */
const TODAY = '2026-10-28';
let store: ClientStore;
let write: WriteContext;
beforeEach(async () => {
  ({ store } = await openTestStore({ newId: () => crypto.randomUUID() }));
  write = { store, today: () => TODAY, textSource: 'desktop_text' };
});

const item = (title: string, over: Partial<PlanReplyItem> = {}): PlanReplyItem => ({
  title,
  minutes: 0,
  guess: 30,
  at: '',
  until: '',
  part: 'none',
  day: '',
  kind: 'work',
  weekdays: [],
  hours: 'none',
  ...over,
});
const work = item('work', { at: '09:00', until: '18:00', hours: 'work' });
const sleep = item('sleep', { at: '23:00', guess: 480, hours: 'sleep' });

const sourceOf = () => scheduleSourceQuery(store, TODAY).queryFn();
async function start(items: PlanReplyItem[], over: Partial<PlanReply> = {}) {
  const reply: PlanReply = { kind: 'schedule', days: [], free: [], items, ...over };
  const source = await sourceOf();
  return { source, draft: startSchedule(planRequest(reply, TODAY), source) };
}
const text = (draft: ScheduleDraft, source: Awaited<ReturnType<typeof sourceOf>>) =>
  viewSchedule(draft, source).map(({ line, fields, state }) => {
    const { title, kind } = fields;
    return `${state} ${title}: ${describeRoutine({ id: line.routine?.id ?? '', ...fields })}, ${kind}`;
  });
const read = async (items: PlanReplyItem[], over?: Partial<PlanReply>) => {
  const { draft, source } = await start(items, over);
  return text(draft, source);
};
const addStarters = (...keys: string[]) =>
  runWrite(write, 'routine.addStarters', { keys, today: TODAY });
const list = async () =>
  (await store.repos.routines.list(store.db)).map(
    (each) => `${each.title} ${describeRoutine(each)}`,
  );

async function save(items: PlanReplyItem[]) {
  const { draft, source } = await start(items);
  const lines = scheduleToSave(viewSchedule(draft, source));
  if (!lines) throw new Error('nothing to save');
  return runWrite(write, 'routine.saveSchedule', { today: TODAY, lines });
}

describe('a regular schedule', () => {
  it('finds times around work and sleep for what has none', async () => {
    expect(await read([work, item('exercise', { guess: 60 }), item('read'), sleep])).toEqual([
      'new work: Every weekday · 09:00–18:00 · tasks can go here, assumed',
      'new exercise: Every day · 07:00–08:00, confirm',
      'new read: Every day · 08:10–08:40, confirm',
      'new sleep: Every day · 23:00–07:00, assumed',
    ]);
  });

  it('puts lunch inside work hours, and nothing else there', async () => {
    const lunch = item('lunch', { kind: 'break', guess: 45 });
    expect(await read([work, lunch, item('tidy the shed', { minutes: 240 })])).toEqual([
      'new work: Every weekday · 09:00–18:00 · tasks can go here, assumed',
      'new lunch: Every day · 12:00–12:45, confirm',
      'new tidy the shed: Every day · 18:00–22:00, confirm',
    ]);
  });

  it('reads the days, a part of the day, and a night said as 11 to 6:30', async () => {
    const days = { weekdays: ['monday', 'thursday'] as const };
    expect(
      await read([
        item('swim', { at: '07:00', until: '08:00', weekdays: [...days.weekdays] }),
        item('read', { part: 'evening' }),
        item('sleep', { at: '11:00', until: '06:30', hours: 'sleep' }),
      ]),
    ).toEqual([
      'new swim: Every week on Mon, Thu · 07:00–08:00, confirm',
      'new read: Every day · 17:00–17:30, confirm',
      'new sleep: Every day · 23:00–06:30, assumed',
    ]);
    expect(await read([item('swim')], { days: ['saturday', 'sunday'] })).toEqual([
      'new swim: Every week on Sat, Sun · 07:00–07:30, confirm',
    ]);
  });

  it('gives work and sleep their usual hours when none were said', async () => {
    const unsaid = { at: '', until: '' };
    expect(
      await read([
        { ...work, ...unsaid, guess: 0 },
        { ...sleep, ...unsaid },
      ]),
    ).toEqual([
      'new work: Every weekday · 09:00–17:00 · tasks can go here, assumed',
      'new sleep: Every day · 23:00–07:00, assumed',
    ]);
  });

  it('saves without a time what has no room, and says so', async () => {
    const { draft, source } = await start([item('paint', { minutes: 120 })], {
      free: [{ from: '18:00', to: '19:00' }],
    });
    const [row] = viewSchedule(draft, source);
    expect(row).toMatchObject({ noRoom: true, fields: { windowStart: null, windowEnd: null } });
    expect(scheduleToSave(viewSchedule(draft, source))).toHaveLength(1);
  });

  it('changes a routine you have instead of adding a second one', async () => {
    await addStarters('sleep', 'work-hours', 'read');
    expect(await read([sleep, { ...work, until: '17:30' }, item('Read')])).toEqual([
      'same Sleep: Every day · 23:00–07:00, assumed',
      'change Work hours: Every weekday · 09:00–17:30 · tasks can go here, assumed',
      'change Read: Every day · 07:00–07:30, confirm',
    ]);
    // A second line of one title is a routine of its own.
    expect(await read([sleep, item('sleep', { at: '14:00', guess: 30 })])).toMatchObject([
      expect.stringMatching(/^same Sleep/),
      expect.stringMatching(/^new sleep/),
    ]);
  });

  it('keeps a routine’s time when none was said', async () => {
    await save([item('read', { at: '21:00', minutes: 30 })]);
    expect(await read([item('read')])).toEqual(['same read: Every day · 21:00–21:30, confirm']);
    expect(await read([item('read', { weekdays: ['sunday'] })])).toEqual([
      'change read: Every week on Sun · 21:00–21:30, confirm',
    ]);
  });

  it('says what is in the way, on days they share', async () => {
    const at = (title: string, ...weekdays: PlanReplyItem['weekdays']) =>
      item(title, { at: '18:00', minutes: 60, weekdays });
    const { draft, source } = await start([at('swim', 'monday'), at('run', 'tuesday'), at('cook')]);
    const overlaps = (from: ScheduleDraft) => viewSchedule(from, source).map((row) => row.overlaps);
    expect(overlaps(draft)).toEqual([['cook'], ['cook'], ['swim', 'run']]);
    expect(overlaps(tickLine(draft, 'line-2', false))).toEqual([[], [], []]);
  });

  it('moves the rest around a time you set, and leaves one you didn’t touch free to move', async () => {
    const { draft, source } = await start([item('gym', { guess: 60 }), item('read')]);
    const [gym] = viewSchedule(draft, source);
    if (!gym) throw new Error('no line');
    const renamed = editLine(draft, 'line-0', gym.fields, { ...gym.fields, title: 'Gym' });
    expect(text(renamed, source)[0]).toBe('new Gym: Every day · 07:00–08:00, confirm');
    expect(renamed.lines[0]?.time).toBe('find');
    const moved = editLine(renamed, 'line-0', gym.fields, {
      ...gym.fields,
      windowStart: '18:00',
      windowEnd: '19:00',
    });
    expect(text(moved, source)).toEqual([
      'new gym: Every day · 18:00–19:00, confirm',
      'new read: Every day · 07:00–07:30, confirm',
    ]);
    const untimed = { ...gym.fields, windowStart: null, windowEnd: null };
    const [row] = viewSchedule(editLine(draft, 'line-0', gym.fields, untimed), source);
    expect(row).toMatchObject({ noRoom: false, fields: { windowStart: null } });
  });

  it('saves all of it, and one undo takes all of it back', async () => {
    await addStarters('sleep', 'work-hours');
    const id = starterRoutineId('sleep');
    await runWrite(write, 'routine.pause', { id });
    const before = await list();
    const undo = await save([{ ...sleep, at: '22:30' }, item('read')]);
    expect(await list()).toEqual([
      'Sleep Every day · 22:30–06:30',
      'Work hours Every weekday · 09:00–17:00 · tasks can go here',
      'read Every day · 06:30–07:00',
    ]);
    expect((await store.repos.routines.getById(store.db, id))?.pausedAt).toBeNull();
    const today = await store.repos.routines.daysOn(store.db, TODAY);
    expect(today.map(({ routine }) => routine.title)).toContain('read');

    await runWrite(write, 'routine.undoSchedule', scheduleUndoSchema.parse(undo));
    expect(await list()).toEqual(before);
    expect((await store.repos.routines.getById(store.db, id))?.pausedAt).not.toBeNull();
  });
});
