import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteContext } from './actions';

async function context() {
  const { store } = await openTestStore();
  const write: WriteContext = { store, today: () => '2026-12-31', textSource: 'desktop_text' };
  return write;
}
const body = { steps: [{ do: 'sync' as const }] };

describe('saving a taught recipe', () => {
  it('refuses the names of built-in commands and their other names, for commands only', async () => {
    const write = await context();
    for (const name of ['done', 'Sync', 'days']) {
      await expect(
        runWrite(write, 'recipe.save', { recipe: { kind: 'command', name, body } }),
      ).rejects.toMatchObject({ code: 'recipe_name_taken' });
    }
    const shortcut = {
      title: 'Finished work',
      categoryId: '01900000-0000-7000-8000-000000000001',
      projectId: null,
      tagPaths: [],
      metrics: {},
      numberMetric: null,
    };
    await runWrite(write, 'recipe.save', {
      recipe: { kind: 'shortcut', name: 'done', body: shortcut },
    });
    expect(await write.store.repos.recipes.list(write.store.db)).toHaveLength(1);
  });

  it('saves, switches off and deletes', async () => {
    const write = await context();
    const list = () => write.store.repos.recipes.list(write.store.db);
    const { id } = await runWrite(write, 'recipe.save', {
      recipe: { kind: 'command', name: 'shutdown', body },
    });
    await runWrite(write, 'recipe.setEnabled', { id, enabled: false });
    expect(await list()).toMatchObject([{ name: 'shutdown', enabled: false }]);
    await runWrite(write, 'recipe.remove', { id });
    expect(await list()).toEqual([]);
  });
});
