import { type ClientStore, listOutbox, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { RecipeStep, TeachReply, TeachStep } from '@avchetan/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { PAGES } from '../commands/pages';
import { checkCommand } from '../commands/taught/draft';
import { teachDraft } from './draft';
import { type TryDeps, tryRecipe } from './try-recipe';

const health = seedCategoryId('health');
const TODAY = '2026-12-31';
let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
});

const step = (over: Partial<TeachStep>): TeachStep => ({
  do: 'log',
  text: '',
  list: 'none',
  day: 'none',
  tag: '',
  ...over,
});
const reply = (over: Partial<TeachReply>): TeachReply => ({
  kind: 'command',
  reason: '',
  name: 'mine',
  steps: [],
  shortcut: null,
  ...over,
});
const gym = {
  title: 'Workout',
  category: 'health',
  project: '',
  tags: ['#Fitness'],
  numbers: [{ key: 'duration_min', value: 60 }],
};
const draftOf = (made: TeachReply) => teachDraft(made, { store, places: PAGES });

describe('teachDraft', () => {
  it('turns each step into the form’s', async () => {
    const steps = [
      step({ text: 'Left #work' }),
      step({ do: 'add_task', text: 'Fix: {words}', day: 'monday' }),
      step({ do: 'add_task', text: 'Someday' }),
      step({ do: 'done', text: 'ferns' }),
      step({ do: 'show', list: 'tasks_done', day: 'yesterday' }),
      step({ do: 'show', list: 'tasks_overdue', day: 'today' }),
      step({ do: 'show', list: 'entries', text: 'run' }),
      step({ do: 'open', text: 'Trends' }),
    ];
    const made = await draftOf(reply({ name: '/Mine ', steps }));
    expect(made).toEqual({
      kind: 'command',
      notes: [],
      draft: {
        name: 'mine',
        steps: [
          { do: 'log', text: 'Left #work' },
          { do: 'add_task', title: 'Fix: {words}', due: 'monday' },
          { do: 'add_task', title: 'Someday', due: null },
          { do: 'done', words: 'ferns' },
          { do: 'show', what: 'tasks_done', when: 'yesterday' },
          { do: 'show', what: 'tasks_overdue' },
          { do: 'show', what: 'entries', when: 'today', words: 'run', tag: null },
          { do: 'open', page: 'trends' },
        ],
      },
    });
  });

  it('refuses a built-in name, and says when a page isn’t there', async () => {
    const made = await draftOf(
      reply({ name: 'sync', steps: [step({ do: 'open', text: 'zzzz' })] }),
    );
    expect(made.notes).toEqual(['No page called “zzzz”. Choose one.']);
    if (made.kind !== 'command') throw new Error('expected a command');
    expect(checkCommand(made.draft)).toMatchObject({ ok: false, name: expect.any(String) });
  });

  it('matches the category and project on the device', async () => {
    const made = await draftOf(reply({ kind: 'shortcut', name: 'Gym', shortcut: gym }));
    expect(made).toMatchObject({
      kind: 'shortcut',
      notes: [],
      draft: {
        name: 'gym',
        title: 'Workout',
        categoryId: health,
        projectId: '',
        tags: 'fitness',
        rows: [{ key: 'duration_min', value: '60' }],
        numberMetric: 'duration_min',
      },
    });
  });

  it('leaves a name it doesn’t find empty and says so, making nothing', async () => {
    const before = (await listOutbox(store.db)).length;
    const shortcut = {
      ...gym,
      category: 'Alchemy',
      project: 'Nowhere',
      numbers: [{ key: 'mana', value: 3 }],
    };
    const made = await draftOf(reply({ kind: 'shortcut', shortcut }));
    expect(made.notes).toHaveLength(3);
    expect(made.draft).toMatchObject({ categoryId: '', projectId: '', rows: [], numberMetric: '' });
    expect(await listOutbox(store.db)).toHaveLength(before);
  });

  it('follows a merged category', async () => {
    const id = await store.write(async (tx) => {
      const { categories } = store.repos;
      const { id } = await categories.create(tx, {
        name: 'Sport',
        description: '',
        origin: 'user',
      });
      await categories.merge(tx, id, health);
      return id;
    });
    expect(id).not.toBe(health);
    const shortcut = { ...gym, category: 'sport' };
    const made = await draftOf(reply({ kind: 'shortcut', shortcut }));
    expect(made.draft).toMatchObject({ categoryId: health });
  });
});

describe('tryRecipe', () => {
  const deps = (): TryDeps => ({
    store,
    today: () => TODAY,
    timeZone: () => 'UTC',
    device: 'PC',
    places: PAGES,
  });
  const command = (...steps: RecipeStep[]) =>
    ({ kind: 'command', name: 'mine', body: { steps } }) as const;
  const addTask = (title: string, dueDate: string | null = null) =>
    store.write((tx) => store.repos.tasks.create(tx, { title, dueDate }));

  it('shows what each step would do, with lists, and changes nothing', async () => {
    await addTask('Water the ferns', TODAY);
    const before = (await listOutbox(store.db)).length;
    const tried = await tryRecipe(
      deps(),
      command(
        { do: 'done', words: 'ferns' },
        { do: 'log', text: 'Called {words}' },
        { do: 'show', what: 'tasks_due', when: 'today' },
        { do: 'sync' },
        { do: 'lock' },
      ),
      'Asha',
    );
    expect(tried).toMatchObject({
      problem: null,
      lines: [
        { text: 'Done: Water the ferns' },
        { text: 'Log “Called Asha”' },
        { list: { lines: [{ text: 'Water the ferns' }] } },
        { text: 'Sync now' },
        { text: 'Lock Avchetan' },
      ],
    });
    expect(await listOutbox(store.db)).toHaveLength(before);
    expect(await store.queries.openTasks(store.db)).toHaveLength(1);
  });

  it('says why nothing would run, asks for words, and names the tasks to pick from', async () => {
    const done = command({ do: 'done', words: '{words}' });
    expect(await tryRecipe(deps(), done, '')).toMatchObject({
      problem: expect.stringMatching(/mine/),
    });
    expect(await tryRecipe(deps(), done, 'call')).toMatchObject({
      problem: 'No open task matches “call”',
    });
    await addTask('Call Asha');
    await addTask('Call the plumber');
    expect((await tryRecipe(deps(), done, 'call')).lines[0]?.text).toMatch(
      /Asha.*plumber|plumber.*Asha/,
    );
  });

  it('reads a shortcut as the capture box would', async () => {
    const body = {
      title: 'Workout',
      categoryId: health,
      projectId: null,
      tagPaths: [],
      metrics: { duration_min: 60 },
      numberMetric: 'duration_min',
    };
    const recipe = { kind: 'shortcut', name: 'gym', body } as const;
    expect((await tryRecipe(deps(), recipe, 'gym 45')).lines).toEqual([
      { text: 'Log Workout · Duration: 45 min · Health' },
    ]);
    expect((await tryRecipe(deps(), recipe, 'gym was closed')).problem).toMatch(/normal entry/);
  });
});
