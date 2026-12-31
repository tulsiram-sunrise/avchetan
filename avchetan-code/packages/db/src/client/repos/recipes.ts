import {
  commandBodySchema,
  derivedId,
  isRecipeName,
  type RecipeBody,
  type RecipeKind,
  recipeNameKey,
  shortcutBodySchema,
  ValidationError,
} from '@avchetan/shared';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { normalizeMetrics } from '../../metrics/metrics';
import { recipeBodyWireSchema } from '../../schema/recipes';
import { recipes } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import {
  getById,
  live,
  type RepoDeps,
  type Row,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';

/**
 * Taught commands and shortcuts (ADR-0044, docs/product/teach-avchetan.md). A body is checked
 * data, never code; `readRecipe` checks it again before it runs, since rows also come from sync.
 */

export type Recipe = Row<typeof recipes>;

export const recipeFieldsSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('command'), name: z.string(), body: commandBodySchema }),
  z.object({ kind: z.literal('shortcut'), name: z.string(), body: shortcutBodySchema }),
]);
export type RecipeFields = { name: string } & RecipeBody;

/** The same name taught on two devices is one row, so the last change wins. */
export function recipeId(kind: RecipeKind, name: string): string {
  return derivedId('recipe', kind, recipeNameKey(name));
}

function invalid(issues: readonly { path: PropertyKey[] }[] = []): ValidationError {
  // Where it is wrong, never the text itself (non-negotiable rule 11).
  return new ValidationError('invalid_recipe', 'A command or shortcut that can’t be saved', {
    details: { paths: issues.map((issue) => issue.path.map(String).join('.')) },
  });
}

/** Metrics as the registry stores them; one it can't read is refused, not dropped. */
function withCheckedMetrics(fields: RecipeFields): RecipeFields {
  if (fields.kind === 'command') return fields;
  const { metrics, issues } = normalizeMetrics(fields.body.metrics);
  if (issues.length > 0) throw invalid();
  const body = shortcutBodySchema.safeParse({ ...fields.body, metrics });
  if (!body.success) throw invalid(body.error.issues);
  return { ...fields, body: body.data };
}

/** What may be saved: a body this version can run and sync will carry, under a usable name. */
function checked(raw: RecipeFields): RecipeFields {
  const parsed = recipeFieldsSchema.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error.issues);
  const fields = withCheckedMetrics(parsed.data);
  if (!recipeBodyWireSchema.safeParse(fields.body).success) throw invalid();
  const name = recipeNameKey(fields.name);
  if (!isRecipeName(name)) {
    throw new ValidationError('invalid_recipe_name', 'Not a name for a command or shortcut');
  }
  return { ...fields, name };
}

async function liveRecipe(db: Tx, id: string): Promise<Recipe | undefined> {
  const recipe = await getById(db, recipes, id);
  return recipe?.deletedAt ? undefined : recipe;
}

export function recipesRepo(deps: RepoDeps) {
  return {
    /**
     * Saves a new recipe, or changes `replaces`. A changed name is another row: the old one goes
     * in the same transaction and its switch is kept.
     */
    async save(tx: Tx, raw: RecipeFields, replaces?: string): Promise<Recipe> {
      const { kind, name, body } = checked(raw);
      const id = recipeId(kind, name);
      if (id !== replaces && (await liveRecipe(tx, id))) {
        throw new ValidationError('recipe_name_taken', 'You already taught that name');
      }
      const old = replaces ? await liveRecipe(tx, replaces) : undefined;
      if (replaces && !old) {
        throw new ValidationError('not_found', 'That command or shortcut was deleted');
      }
      if (old && old.id !== id) await softDeleteSynced(tx, deps, recipes, [old.id]);
      return upsertSynced(tx, deps, recipes, {
        id,
        kind,
        name,
        body,
        enabled: old?.enabled ?? true,
      });
    },

    /** Every recipe by name, also those from a newer device that this version can't run. */
    list(db: ClientDb | Tx): Promise<Recipe[]> {
      return db
        .select()
        .from(recipes)
        .where(live(recipes))
        .orderBy(asc(recipes.name), asc(recipes.kind));
    },

    setEnabled(tx: Tx, id: string, enabled: boolean): Promise<Recipe> {
      return updateSynced(tx, deps, recipes, id, { enabled });
    },

    /** Deletes a recipe; returns whether there was one. */
    async remove(tx: Tx, id: string): Promise<boolean> {
      return (await softDeleteSynced(tx, deps, recipes, [id])).length > 0;
    },
  };
}
