import { MAX_RECIPE_NAME_CHARS, recipeNameKey } from '@avchetan/shared';
import { and, sql } from 'drizzle-orm';
import { rawLogs } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';

/**
 * How many entries are exactly this word, capitals and spaces around it aside: a capture
 * shortcut's word may be one already in use (docs/product/teach-avchetan.md §3). Compared here,
 * since SQLite lowers only A to Z.
 */
export async function countExactEntries(db: ClientDb, word: string): Promise<number> {
  const name = recipeNameKey(word);
  const short = await db
    .select({ content: rawLogs.content })
    .from(rawLogs)
    // Twice the longest name, for letters typed as two characters (an accent on its own).
    .where(
      and(live(rawLogs), sql`length(trim(${rawLogs.content})) <= ${MAX_RECIPE_NAME_CHARS * 2}`),
    );
  return short.filter(({ content }) => recipeNameKey(content) === name).length;
}
