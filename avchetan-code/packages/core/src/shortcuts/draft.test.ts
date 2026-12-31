import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { ShortcutBody } from '@avchetan/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkShortcut, shortcutDraft, withRows } from './draft';
import { loadTaught } from './taught-list';

const health = seedCategoryId('health');
const BODY: ShortcutBody = {
  title: 'Workout',
  categoryId: health,
  projectId: null,
  tagPaths: ['fitness'],
  metrics: { duration_min: 60 },
  numberMetric: 'duration_min',
};

describe('checkShortcut', () => {
  it('turns the form into a shortcut, and back into the same form', () => {
    const typed = {
      ...shortcutDraft(' Gym '),
      title: ' Workout ',
      categoryId: health,
      tags: '#Fitness, fitness,',
      rows: [{ key: 'duration_min', value: '1h' }],
      numberMetric: 'duration_min',
    };
    expect(checkShortcut(typed)).toEqual({ ok: true, name: 'gym', body: BODY });
    expect(checkShortcut(shortcutDraft('gym', BODY))).toEqual({
      ok: true,
      name: 'gym',
      body: BODY,
    });
  });

  it('says what is missing in an empty form', () => {
    expect(checkShortcut(shortcutDraft())).toMatchObject({
      ok: false,
      problems: {
        name: expect.any(String),
        title: expect.any(String),
        category: 'Choose a category.',
        number: null,
      },
    });
  });

  it('works with no number at all', () => {
    const typed = { ...shortcutDraft('pill'), title: 'Took pill', categoryId: health };
    expect(checkShortcut(typed)).toMatchObject({
      ok: true,
      body: { metrics: {}, numberMetric: null },
    });
  });

  it('lets a typed number change the first number added, and follows that row', () => {
    const duration = { key: 'duration_min', value: '' };
    const distance = { key: 'distance_km', value: '' };
    const added = withRows(shortcutDraft('run'), [duration]);
    expect(added.numberMetric).toBe('duration_min');
    expect(checkShortcut(added)).toMatchObject({
      problems: { number: expect.stringMatching(/usual value/) },
    });
    expect(withRows(added, [distance]).numberMetric).toBe('distance_km');
    expect(withRows(added, [duration, distance]).numberMetric).toBe('duration_min');
    expect(withRows(added, []).numberMetric).toBe('');
    const none = { ...added, numberMetric: '' };
    expect(withRows(none, [duration, distance]).numberMetric).toBe('');
  });

  it('points at a number out of range, and keeps what the form can’t show', () => {
    const wrong = { ...shortcutDraft('gym', BODY), rows: [{ key: 'duration_min', value: 'x' }] };
    expect(checkShortcut(wrong)).toMatchObject({ ok: false, problems: { rows: [{ index: 0 }] } });
    const withMeal = { ...BODY, metrics: { duration_min: 60, meal: 'lunch' } };
    expect(checkShortcut(shortcutDraft('gym', withMeal), withMeal)).toMatchObject({
      body: { metrics: { duration_min: 60, meal: 'lunch' } },
    });
  });
});

describe('loadTaught', () => {
  let store: ClientStore;
  beforeEach(async () => {
    ({ store } = await openTestStore());
  });

  it('says what each does, and why one doesn’t work', async () => {
    const steps = [
      { do: 'log', text: 'Left' },
      { do: 'open', page: 'tasks' },
    ] as const;
    const old = await store.write(async (tx) => {
      const { recipes, categories } = store.repos;
      const category = await categories.create(tx, {
        name: 'Old',
        description: '',
        origin: 'user',
      });
      await recipes.save(tx, { kind: 'command', name: 'leaving', body: { steps: [...steps] } });
      // Taught before a version that has the command itself.
      await recipes.save(tx, { kind: 'command', name: 'sync', body: { steps: [...steps] } });
      const gym = await recipes.save(tx, { kind: 'shortcut', name: 'gym', body: BODY });
      await recipes.setEnabled(tx, gym.id, false);
      const body = { ...BODY, categoryId: category.id };
      await recipes.save(tx, { kind: 'shortcut', name: 'old', body });
      return category;
    });
    await store.write((tx) => store.repos.categories.archive(tx, old.id));

    const rows = await loadTaught(store, (page) => page.toUpperCase());
    const row = (name: string) => rows.find(({ recipe }) => recipe.name === name);
    expect(row('leaving')).toMatchObject({ summary: 'Log “Left” · Open TASKS', problem: null });
    expect(row('gym')).toMatchObject({
      summary: 'Workout · Duration: 1 h · Health · #fitness',
      problem: null,
    });
    expect(row('sync')?.problem).toMatch(/Rename/);
    expect(row('old')?.problem).toMatch(/archived/);

    // The phone has nowhere to edit them.
    const problems = (await loadTaught(store, undefined, ' on your PC')).map(
      (each) => each.problem,
    );
    expect(problems).toContain(
      'Avchetan now has its own /sync. Rename this one on your PC to use it.',
    );
    expect(problems).toContain(
      'Its category or project was archived or deleted. Edit it on your PC to choose another.',
    );
  });
});
