import { recipeFieldsSchema } from '@avchetan/db/sqlite';
import { recipeNameKey, ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import { BUILT_IN_ALIASES, isCommandName } from '../commands/registry';
import { idArgs } from './args';
import { action } from './define';

/** A name the app already uses after `/`. Only commands clash: a shortcut is typed without it. */
export function isBuiltInCommand(name: string): boolean {
  const key = recipeNameKey(name);
  return isCommandName(key) || Object.hasOwn(BUILT_IN_ALIASES, key);
}

/** Settings → Capture box → Taught (docs/product/teach-avchetan.md §4, ADR-0044). */
export const RECIPE_ACTIONS = {
  /** `replaces` is the recipe being changed; with another name it is another row. */
  'recipe.save': action(
    z.object({ recipe: recipeFieldsSchema, replaces: z.string().min(1).optional() }),
    ({ store }, { recipe, replaces }) => {
      if (recipe.kind === 'command' && isBuiltInCommand(recipe.name)) {
        throw new ValidationError('recipe_name_taken', 'Avchetan has a command with that name');
      }
      return store.write((tx) => store.repos.recipes.save(tx, recipe, replaces));
    },
  ),
  'recipe.setEnabled': action(idArgs.extend({ enabled: z.boolean() }), ({ store }, args) =>
    store.write((tx) => store.repos.recipes.setEnabled(tx, args.id, args.enabled)),
  ),
  'recipe.remove': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.recipes.remove(tx, id)),
  ),
};
