import { MAX_RECIPE_CHARS } from '@avchetan/shared';
import { z } from 'zod';

/**
 * What a synced recipe's body may be (ADR-0044): any small object, so one from a newer device
 * passes on. `readRecipe` checks what it holds before it runs.
 */
export const recipeBodyWireSchema = z
  .record(z.string(), z.json())
  .refine((body) => JSON.stringify(body).length <= MAX_RECIPE_CHARS, 'Recipe too big');
