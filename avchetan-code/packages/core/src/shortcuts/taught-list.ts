import type { ClientStore, Recipe } from '@avchetan/db/sqlite';
import { type RecipeBody, readRecipe } from '@avchetan/shared';
import { stepText } from '../commands/taught/describe';
import { isBuiltInCommand } from '../writes/recipe-actions';
import { loadShortcutParts, resolveShortcut, shortcutText } from './match';

/** One row of Settings → Capture box → Taught (docs/product/teach-avchetan.md §4). */
export type TaughtItem = {
  recipe: Recipe;
  /** Null when a newer version made it: it can be deleted here, not changed. */
  read: RecipeBody | null;
  /** What it does, in one line. */
  summary: string;
  /** Why it doesn't work now, and what to do. */
  problem: string | null;
};

const UPDATE = 'Update Avchetan on this device to use this.';
const GONE = 'Its category or project was archived or deleted. Edit it to choose another.';

/** Everything taught, commands and shortcuts, on or off, by name. */
export async function loadTaught(
  store: ClientStore,
  pageName?: (page: string) => string,
): Promise<TaughtItem[]> {
  const recipes = await store.repos.recipes.list(store.db);
  const parts = await loadShortcutParts(store, store.db);
  return recipes.map((recipe) => {
    const read = readRecipe(recipe.kind, recipe.body);
    if (!read) return { recipe, read, summary: '', problem: UPDATE };
    if (read.kind === 'command') {
      const summary = read.body.steps.map((step) => stepText(step, pageName)).join(' · ');
      const problem = isBuiltInCommand(recipe.name)
        ? `Avchetan now has its own /${recipe.name}. Rename this one to use it.`
        : null;
      return { recipe, read, summary, problem };
    }
    const shortcut = resolveShortcut(recipe, parts);
    if (!shortcut) return { recipe, read, summary: read.body.title, problem: GONE };
    return {
      recipe,
      read,
      summary: shortcutText({ shortcut, metrics: read.body.metrics }),
      problem: null,
    };
  });
}
