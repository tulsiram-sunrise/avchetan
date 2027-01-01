import { createUndoStack, PAGES, parseCommand, rememberCapture } from '@avchetan/core';
import { type ClientStore, listOutbox } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { RecipeStep } from '@avchetan/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type PhoneCommandDeps, phoneSuggestions, planPhoneCommand } from './command-plan';

let store: ClientStore;
let deps: PhoneCommandDeps;
const opened = vi.fn(async (_id: string, _text: string) => {});
const open = { platform: 'phone' as const, places: PAGES, open: opened };

beforeEach(async () => {
  ({ store } = await openTestStore());
  deps = {
    write: { store, today: () => '2026-11-07', textSource: 'mobile_text' },
    words: { device: 'phone', syncPlace: 'More → Sync' },
    today: () => '2026-11-07',
    makeBrief: vi.fn(async () => 'made' as const),
    syncNow: vi.fn(async () => 'synced' as const),
    openDays: vi.fn(async () => {}),
    openPlan: vi.fn(async () => {}),
    openSearch: vi.fn(async () => {}),
    changed: vi.fn(),
    undo: createUndoStack(),
    timeZone: () => 'UTC',
    lockNow: vi.fn(async () => 'Locked'),
    captured: vi.fn(),
  };
});

async function plan(text: string) {
  const parsed = parseCommand(text);
  if (!parsed) throw new Error('not a command');
  const recipes = await store.repos.recipes.list(store.db);
  return planPhoneCommand(deps, open, parsed, await store.queries.openTasks(store.db), recipes);
}

async function run(text: string) {
  const planned = await plan(text);
  if (planned.kind !== 'run') throw new Error(`expected a run plan, got ${planned.kind}`);
  return planned.run();
}

const addTask = (title: string) => store.write((tx) => store.repos.tasks.create(tx, { title }));

describe('the phone’s commands', () => {
  it('suggests only the commands the phone runs', () => {
    const names = (word: string) => phoneSuggestions(word).map(({ name }) => name);
    expect(names('')).toEqual([
      'done',
      'undo',
      'open',
      'today',
      'tasks',
      'people',
      'search',
      'trends',
      'plan',
    ]);
    expect(names('dn')).toEqual(['done']);
    expect(names('ulk')).toEqual([]);
  });

  it('says what it can do for a bare /', async () => {
    expect(await plan('/')).toEqual({
      kind: 'hint',
      text: 'On the phone: /done and words from a task, /undo, /plan and what you have to do, or /open and a page',
    });
  });

  it('marks the matching task done, then /undo reopens it, both synced', async () => {
    const task = await addTask('Water the plants');

    expect(await plan('/done plants')).toMatchObject({ label: 'Done: Water the plants' });
    expect((await run('/done plants')).message).toBe('Done: Water the plants');
    expect(await store.queries.openTasks(store.db)).toEqual([]);

    expect((await run('/undo')).message).toBe('Reopened: Water the plants');
    expect((await store.queries.openTasks(store.db)).map((open) => open.id)).toEqual([task.id]);
    expect((await listOutbox(store.db)).some((entry) => entry.recordId === task.id)).toBe(true);
  });

  it('lets you pick when several tasks match', async () => {
    await addTask('Call the bank');
    await addTask('Call the dentist');

    expect(await plan('/done call')).toMatchObject({ kind: 'choose' });
  });

  it('takes back the entry just saved', async () => {
    const rawLog = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Bought oranges',
        source: 'mobile_text',
        capturedTz: 'UTC',
        explicitTagPaths: [],
      }),
    );
    rememberCapture(deps, rawLog);

    expect((await run('/undo')).message).toBe('Deleted: “Bought oranges”');
    expect(await plan('/undo')).toEqual({
      kind: 'hint',
      text: 'Nothing to undo since Avchetan started',
    });
  });

  it.each([
    [
      '/sync',
      '/sync is on the PC only for now. On the phone: /done and words from a task, /undo, /plan and what you have to do, or /open and a page',
    ],
    [
      '/fly away',
      'Not a command. On the phone: /done and words from a task, /undo, /plan and what you have to do, or /open and a page',
    ],
  ])('keeps to its own commands: %s', async (text, message) => {
    expect(await plan(text)).toMatchObject({ kind: 'error', message });
  });

  it('opens Plan my day with the words, and saves nothing itself', async () => {
    const before = await listOutbox(store.db);
    await run('/plan tomorrow: report 2h, gym');
    expect(deps.openPlan).toHaveBeenCalledWith('tomorrow: report 2h, gym');
    expect(await listOutbox(store.db)).toEqual(before);
    expect(await plan(`/plan ${'x'.repeat(501)}`)).toMatchObject({ kind: 'error' });
  });

  it('asks you to tap a command that fits a part of a word', async () => {
    expect(await plan('/und')).toEqual({ kind: 'hint', text: 'Tap a command' });
  });
});

describe('commands taught on the PC', () => {
  const teach = (name: string, steps: RecipeStep[]) =>
    store.write((tx) => store.repos.recipes.save(tx, { kind: 'command', name, body: { steps } }));
  const openTitles = async () =>
    (await store.queries.openTasks(store.db)).map(({ title }) => title).sort();

  it('are suggested by name while on, beside the phone’s own', async () => {
    const recipe = await teach('leaving', [{ do: 'sync' }]);
    const list = () => store.repos.recipes.list(store.db);
    expect(phoneSuggestions('lea', await list())).toEqual([{ taught: true, name: 'leaving' }]);
    expect(await plan('/lea')).toEqual({ kind: 'hint', text: 'Tap a command' });

    await store.write((tx) => store.repos.recipes.setEnabled(tx, recipe.id, false));
    expect(phoneSuggestions('lea', await list())).toEqual([]);
    expect(await plan('/leaving')).toMatchObject({ kind: 'error' });
  });

  it('list several changes to confirm, and one undo takes them all back', async () => {
    await addTask('Water the plants');
    await teach('leaving', [
      { do: 'done', words: 'plants' },
      { do: 'add_task', title: 'Fix: {words}', due: 'tomorrow' },
      { do: 'log', text: 'Left the office' },
    ]);
    expect(await plan('/leaving')).toMatchObject({ kind: 'hint' });
    expect(await plan('/leaving the door')).toMatchObject({
      kind: 'run',
      confirm: true,
      steps: [
        { text: 'Done: Water the plants' },
        { text: 'Add task “Fix: the door”, due tomorrow' },
        { text: 'Log “Left the office”' },
      ],
    });

    await run('/leaving the door');
    expect(await openTitles()).toEqual(['Fix: the door']);
    const [entry] = await store.queries.recentRawLogs(store.db, { limit: 5 });
    expect(entry).toMatchObject({ content: 'Left the office', source: 'mobile_text' });
    expect(deps.captured).toHaveBeenCalledOnce();

    expect((await run('/undo')).message).toBe('Took back /leaving');
    expect(await openTitles()).toEqual(['Water the plants']);
    expect(await store.queries.recentRawLogs(store.db, { limit: 5 })).toEqual([]);
  });

  it('show a list, and open Search with the words', async () => {
    await addTask('Call the bank');
    await teach('standup', [{ do: 'show', what: 'tasks_overdue' }]);
    expect((await run('/standup')).lists).toEqual([{ title: 'Overdue tasks', lines: [], more: 0 }]);
    await teach('look', [{ do: 'find', words: '{words}' }]);
    await run('/look plumber');
    expect(deps.openSearch).toHaveBeenCalledWith('plumber');
  });

  it('say when a page is only on the PC, or a newer version made the command', async () => {
    await teach('week', [{ do: 'open', page: 'review' }]);
    expect(await plan('/week')).toMatchObject({ message: 'Review is on the PC only for now' });
    await teach('general', [{ do: 'open', page: 'settings:general' }]);
    expect(await plan('/general')).toMatchObject({
      message: 'The Settings page it opens isn’t on this phone',
    });
  });
});

describe('/open and the short commands on the phone', () => {
  it('open the page, and say which pages are on the PC only', async () => {
    await run('/open routnes');
    expect(opened).toHaveBeenCalledWith('routines', '');
    await run('/search plumber');
    expect(opened).toHaveBeenCalledWith('search', 'plumber');
    expect(await plan('/open review')).toMatchObject({
      kind: 'error',
      message: 'Review is on the PC only for now',
    });
    expect(await plan('/settings')).toMatchObject({ kind: 'error', code: 'command_no_match' });
  });

  it('open a page when an unknown command word names one', async () => {
    expect(await plan('/screen time')).toMatchObject({ kind: 'run', label: 'Open Screen time' });
    await run('/screen time');
    expect(opened).toHaveBeenCalledWith('screen-time', '');
  });
});
