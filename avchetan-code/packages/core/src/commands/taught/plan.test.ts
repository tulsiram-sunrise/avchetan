import { type ClientStore, listOutbox } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { localDate, type RecipeStep } from '@avchetan/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { planSharedCommand } from '../handlers';
import { parseCommand } from '../parse';
import { createUndoStack } from '../undo';
import { findTaught, planTaught } from './plan';
import type { TaughtDeps } from './steps';

let store: ClientStore;
let deps: TaughtDeps;

beforeEach(async () => {
  ({ store } = await openTestStore());
  const today = () => localDate(store.clock.now(), 'UTC');
  deps = {
    write: { store, today, textSource: 'desktop_text' },
    words: { device: 'PC', syncPlace: 'Settings' },
    today,
    timeZone: () => 'UTC',
    makeBrief: vi.fn(async () => 'made' as const),
    syncNow: vi.fn(async () => 'synced' as const),
    openDays: vi.fn(async () => {}),
    openSearch: vi.fn(async () => {}),
    changed: vi.fn(),
    captured: vi.fn(),
    lockNow: vi.fn(async () => 'Locked'),
    open: {
      platform: 'pc',
      places: [{ id: 'tasks', name: 'Tasks', words: [] }] as never,
      open: vi.fn(async () => {}),
    },
    undo: createUndoStack(),
  };
});

const addTask = (title: string, dueDate: string | null = null) =>
  store.write((tx) => store.repos.tasks.create(tx, { title, dueDate }));
const openTasks = () => store.queries.openTasks(store.db);
const titles = async () => (await openTasks()).map((task) => task.title).sort();
const entries = async () =>
  (await store.queries.recentRawLogs(store.db, { limit: 50 })).map((log) => log.content);

async function plan(steps: RecipeStep[], words = '') {
  return planTaught(
    deps,
    { kind: 'command', name: 'mine', body: { steps } as never },
    words,
    await openTasks(),
  );
}

async function runnable(steps: RecipeStep[], words = '') {
  const planned = await plan(steps, words);
  if (planned.kind !== 'run') throw new Error(`expected a run plan, got ${planned.kind}`);
  return planned;
}

const LEAVE: RecipeStep[] = [
  { do: 'done', words: 'plants' },
  { do: 'add_task', title: 'Pack lunch', due: 'tomorrow' },
  { do: 'log', text: 'Left the office #work' },
];

describe('planning', () => {
  it('lists the steps, asks again for two changes or more, and writes nothing yet', async () => {
    await addTask('Water the plants');
    const before = (await listOutbox(store.db)).length;
    expect(await runnable(LEAVE)).toMatchObject({
      label: '/mine',
      confirm: true,
      steps: [
        { text: 'Done: Water the plants' },
        { text: 'Add task “Pack lunch”, due tomorrow' },
        { text: 'Log “Left the office #work”' },
      ],
    });
    expect((await listOutbox(store.db)).length).toBe(before);
  });

  it('runs one change, or none, on the first Enter', async () => {
    expect((await runnable([{ do: 'log', text: 'Tea' }, { do: 'sync' }])).confirm).toBe(false);
    expect(await runnable([{ do: 'sync' }])).toMatchObject({ label: 'Sync now', confirm: false });
  });

  it('says what Undo can’t take back', async () => {
    const { steps } = await runnable([{ do: 'log', text: 'Tea' }, { do: 'sync' }]);
    expect(steps?.[1]?.text).toBe('Sync now (Undo doesn’t take this back)');
  });

  it('fills the blank as plain text, and asks for it when it is missing', async () => {
    const steps: RecipeStep[] = [{ do: 'log', text: 'Called {words}' }];
    expect(await plan(steps)).toMatchObject({ kind: 'hint' });
    await (await runnable(steps, "$& {words} $'")).run();
    expect(await entries()).toEqual(["Called $& {words} $'"]);
  });

  it('stops everything when one step can’t run', async () => {
    expect(await plan(LEAVE)).toMatchObject({
      kind: 'error',
      code: 'command_no_match',
      message: 'No open task matches “plants”',
    });
    expect(await plan([{ do: 'open', page: 'nowhere' }])).toMatchObject({ kind: 'error' });
  });

  it('lets the person pick when a step fits several tasks, but only for one step', async () => {
    await addTask('Call mum');
    await addTask('Call the bank');
    const call: RecipeStep = { do: 'done', words: 'call' };
    const planned = await plan([call, { do: 'log', text: 'Calls' }]);
    if (planned.kind !== 'choose') throw new Error('expected a choice');
    const [first, second] = planned.options;
    expect(first?.confirm).toBe(true);
    await second?.run();
    expect(await titles()).toEqual([first?.label]);

    await addTask('Call the vet');
    expect(await plan([call, call])).toMatchObject({ kind: 'error' });
  });

  it('refuses a command from a newer Avchetan as a whole', async () => {
    const body = { steps: [{ do: 'log', text: 'x' }, { do: 'teleport' }] } as never;
    const planned = planTaught(deps, { kind: 'command', name: 'mine', body }, '', []);
    expect(planned).toMatchObject({ kind: 'error', code: 'recipe_needs_update' });
  });
});

describe('running', () => {
  it('makes every change, then takes them all back with one Undo', async () => {
    await addTask('Water the plants');
    const outcome = await (await runnable(LEAVE)).run();
    expect(outcome.message).toBe(
      'Done: Water the plants · Added task “Pack lunch” · Logged “Left the office #work”',
    );
    const [lunch] = await openTasks();
    expect(lunch).toMatchObject({ title: 'Pack lunch' });
    expect(lunch?.dueDate && lunch.dueDate > deps.today()).toBe(true);
    expect(await entries()).toEqual(['Left the office #work']);
    expect(deps.captured).toHaveBeenCalledOnce();
    expect(deps.undo.size).toBe(1);

    const undo = planSharedCommand(deps, 'undo', '', []);
    if (undo.kind !== 'run') throw new Error('expected an undo');
    expect((await undo.run()).message).toBe('Took back /mine');
    expect(await titles()).toEqual(['Water the plants']);
    expect(await entries()).toEqual([]);
    expect(deps.undo.size).toBe(0);
  });

  it('takes back the rest when one of its changes was already deleted by hand', async () => {
    await addTask('Water the plants');
    const outcome = await (await runnable(LEAVE)).run();
    const [lunch] = await openTasks();
    await store.write((tx) => store.repos.tasks.softDelete(tx, lunch?.id ?? ''));
    await outcome.undo?.();
    expect(await titles()).toEqual(['Water the plants']);
  });

  it('takes back the earlier changes when a later one fails', async () => {
    await addTask('Water the plants');
    const planned = await runnable(LEAVE);
    vi.spyOn(store.repos.rawLogs, 'capture').mockRejectedValueOnce(new Error('disk full'));
    await expect(planned.run()).rejects.toMatchObject({
      code: 'recipe_failed',
      message: '/mine didn’t work, so nothing was changed',
    });
    expect(await titles()).toEqual(['Water the plants']);
    expect(deps.undo.size).toBe(0);
  });

  it('leaves a way back when taking back fails too', async () => {
    await addTask('Water the plants');
    const planned = await runnable(LEAVE);
    vi.spyOn(store.repos.rawLogs, 'capture').mockRejectedValueOnce(new Error('disk full'));
    vi.spyOn(store.repos.tasks, 'reopen').mockRejectedValueOnce(new Error('disk full'));
    await expect(planned.run()).rejects.toMatchObject({
      code: 'recipe_failed',
      message: expect.stringContaining('/undo'),
    });
    const entry = deps.undo.peek();
    if (!entry) throw new Error('expected an undo entry');
    await deps.undo.run(entry);
    expect(await titles()).toEqual(['Water the plants']);
  });

  it('keeps the changes when a sync or brief fails, and says so', async () => {
    deps.makeBrief = vi.fn(async () => {
      throw new Error('no model');
    });
    const planned = await runnable([{ do: 'log', text: 'Tea' }, { do: 'brief' }, { do: 'sync' }]);
    const outcome = await planned.run();
    expect(outcome.message).toMatch(/^Logged “Tea” · Make today’s brief: .+ · Synced$/);
    expect(await entries()).toEqual(['Tea']);
  });

  it('opens a page, searches and locks', async () => {
    await (await runnable([{ do: 'open', page: 'tasks' }])).run();
    expect(deps.open.open).toHaveBeenCalledWith('tasks', '');
    await (await runnable([{ do: 'find', words: 'about {words}' }], 'knee')).run();
    expect(deps.openSearch).toHaveBeenCalledWith('about knee');
    expect((await (await runnable([{ do: 'lock' }])).run()).message).toBe('Locked');
    expect(deps.undo.size).toBe(0);
  });
});

describe('show', () => {
  const show = async (step: RecipeStep, words = '') =>
    (await (await runnable([step], words)).run()).lists?.[0];

  it('lists tasks by day, ten at most', async () => {
    const today = deps.today();
    for (let index = 0; index < 12; index += 1) await addTask(`Task ${index}`, today);
    await addTask('Old one', '2020-01-01');
    await addTask('No date');
    const due = await show({ do: 'show', what: 'tasks_due', when: 'today' });
    expect(due).toMatchObject({ title: 'Tasks due today', more: 2 });
    expect(due?.lines).toHaveLength(10);
    const overdue = await show({ do: 'show', what: 'tasks_overdue' });
    expect(overdue?.lines.map((line) => line.text)).toEqual(['Old one']);
  });

  it('lists what was finished', async () => {
    await addTask('Water the plants');
    await (await runnable([{ do: 'done', words: 'plants' }])).run();
    const done = await show({ do: 'show', what: 'tasks_done', when: 'today' });
    expect(done?.lines.map((line) => line.text)).toEqual(['Water the plants']);
    const before = await show({ do: 'show', what: 'tasks_done', when: 'yesterday' });
    expect(before?.lines).toEqual([]);
  });

  it('lists entries by words, tag, both or neither', async () => {
    for (const text of ['Knee hurts #health', 'Slept well #health', 'Knee pads bought']) {
      await (await runnable([{ do: 'log', text }])).run();
    }
    const list = async (words: string | null, tag: string | null) =>
      (await show({ do: 'show', what: 'entries', when: 'today', words, tag }))?.lines
        .map((line) => line.text)
        .sort();
    expect(await list('knee', null)).toEqual(['Knee hurts #health', 'Knee pads bought']);
    expect(await list(null, 'Health')).toEqual(['Knee hurts #health', 'Slept well #health']);
    expect(await list('knee', 'health')).toEqual(['Knee hurts #health']);
    const all = await show({ do: 'show', what: 'entries', when: 'today', words: null, tag: null });
    expect(all?.lines[0]?.text).toBe('Knee pads bought');
    expect(all?.lines).toHaveLength(3);
  });

  it('lists what others owe', async () => {
    expect(await show({ do: 'show', what: 'waiting_on' })).toEqual({
      title: 'Waiting on',
      lines: [],
      more: 0,
    });
  });
});

describe('finding a command', () => {
  const recipe = (name: string, fields = {}) =>
    ({ id: name, kind: 'command', name, enabled: true, body: {}, ...fields }) as never;
  const find = (text: string, recipes: never[], aliases = {}) => {
    const parsed = parseCommand(text, aliases);
    return parsed ? findTaught(parsed, recipes)?.name : undefined;
  };

  it('takes a built-in name first, then a taught one, then a learned word', () => {
    expect(find('/Leave now', [recipe('leave')])).toBe('leave');
    expect(find('/sync', [recipe('sync')])).toBeUndefined();
    expect(find('/finish', [recipe('finish')], { finish: 'done' })).toBe('finish');
  });

  it('skips one that is turned off, and shortcuts', () => {
    expect(find('/leave', [recipe('leave', { enabled: false })])).toBeUndefined();
    expect(find('/gym', [recipe('gym', { kind: 'shortcut' })])).toBeUndefined();
  });
});
