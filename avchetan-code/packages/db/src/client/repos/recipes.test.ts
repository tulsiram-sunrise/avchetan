import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { seedCategoryId } from './categories';
import { type RecipeFields, recipeId } from './recipes';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];
const save = (store: Store, recipe: RecipeFields, replaces?: string) =>
  store.write((tx) => store.repos.recipes.save(tx, recipe, replaces));
const names = async (store: Store) =>
  (await store.repos.recipes.list(store.db)).map((recipe) => `${recipe.kind} ${recipe.name}`);

const standup: RecipeFields = {
  kind: 'command',
  name: 'standup',
  body: { steps: [{ do: 'show', what: 'tasks_done', when: 'yesterday' }] },
};
const gym = {
  kind: 'shortcut',
  name: 'gym',
  body: {
    title: 'Workout',
    categoryId: seedCategoryId('health'),
    projectId: null,
    tagPaths: ['fitness'],
    metrics: { duration_min: 60 },
    numberMetric: 'duration_min',
  },
} as const satisfies { kind: 'shortcut'; name: string; body: unknown };
const asFields = (recipe: unknown) => recipe as RecipeFields;

describe('taught recipes', () => {
  it('saves both kinds, switched on, with the name in lower case', async () => {
    const { store } = await openTestStore();
    expect(await save(store, { ...standup, name: ' StandUp ' })).toMatchObject({
      id: recipeId('command', 'standup'),
      name: 'standup',
      body: standup.body,
      enabled: true,
    });
    await save(store, asFields(gym));
    // The same word may be a command and a shortcut: one is typed after `/`.
    await save(store, { ...standup, name: 'gym' });
    expect(await names(store)).toEqual(['command gym', 'shortcut gym', 'command standup']);
  });

  it('refuses a name that is taken, or isn’t one', async () => {
    const { store } = await openTestStore();
    await save(store, standup);
    await expect(save(store, { ...standup, name: 'STANDUP' })).rejects.toMatchObject({
      code: 'recipe_name_taken',
    });
    await expect(save(store, { ...standup, name: 'stand up' })).rejects.toMatchObject({
      code: 'invalid_recipe_name',
    });
    expect(await names(store)).toEqual(['command standup']);
  });

  it('changes a recipe in place, and keeps it switched off', async () => {
    const { store } = await openTestStore();
    const { id } = await save(store, standup);
    await store.write((tx) => store.repos.recipes.setEnabled(tx, id, false));
    const body = { steps: [{ do: 'sync' as const }] };
    expect(await save(store, { ...standup, body }, id)).toMatchObject({ id, body, enabled: false });
  });

  it('renames in one go: the old name is free again', async () => {
    const { store } = await openTestStore();
    const { id } = await save(store, standup);
    await store.write((tx) => store.repos.recipes.setEnabled(tx, id, false));
    const renamed = await save(store, { ...standup, name: 'morning' }, id);
    expect(renamed).toMatchObject({ id: recipeId('command', 'morning'), enabled: false });
    expect(await names(store)).toEqual(['command morning']);
    expect(await save(store, standup)).toMatchObject({ id, enabled: true });
  });

  it('doesn’t rename onto another recipe, or change a deleted one', async () => {
    const { store } = await openTestStore();
    const { id } = await save(store, standup);
    await save(store, { ...standup, name: 'morning' });
    await expect(save(store, { ...standup, name: 'morning' }, id)).rejects.toMatchObject({
      code: 'recipe_name_taken',
    });
    expect(await names(store)).toEqual(['command morning', 'command standup']);
    await store.write((tx) => store.repos.recipes.remove(tx, id));
    await expect(save(store, { ...standup, name: 'later' }, id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('stores metrics under the registry’s keys, and refuses one it can’t read', async () => {
    const { store } = await openTestStore();
    const metrics = { duration_min: '45 min' };
    const saved = await save(
      store,
      asFields({ ...gym, body: { ...gym.body, metrics, numberMetric: null } }),
    );
    expect(saved.body).toMatchObject({ metrics: { duration_min: 45 } });
    const bad = { ...gym.body, metrics: { duration_min: 'a while' }, numberMetric: null };
    await expect(save(store, asFields({ ...gym, name: 'run', body: bad }))).rejects.toMatchObject({
      code: 'invalid_recipe',
    });
  });

  it('names where a bad body is wrong, never its text', async () => {
    const { store } = await openTestStore();
    const body = { steps: [{ do: 'log', text: 'private words'.repeat(100) }] };
    const error = await save(store, asFields({ ...standup, body })).catch((thrown) => thrown);
    expect(error).toMatchObject({
      code: 'invalid_recipe',
      details: { paths: ['body.steps.0.text'] },
    });
    expect(JSON.stringify([error.message, error.details])).not.toContain('private');
  });

  it('refuses a body that sync would refuse for its size', async () => {
    const { store } = await openTestStore();
    const steps = Array.from({ length: 8 }, () => ({ do: 'log' as const, text: 'x'.repeat(900) }));
    await expect(save(store, { ...standup, body: { steps } })).rejects.toMatchObject({
      code: 'invalid_recipe',
    });
  });

  it('is in the export', async () => {
    const { store } = await openTestStore();
    await save(store, standup);
    const { tables } = await store.exportData();
    expect(tables.recipes).toMatchObject([{ name: 'standup' }]);
  });
});
