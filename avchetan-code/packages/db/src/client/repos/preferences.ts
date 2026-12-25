import { derivedId, ValidationError } from '@avchetan/shared';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { preferenceKeySchema, preferenceValueSchema } from '../../schema/preferences';
import { preferences } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import { live, type RepoDeps, upsertSynced } from '../synced';

/**
 * Choices that follow you to every device, such as the theme (ADR-0040). Unlike `settings`, they
 * sync: one row per key with the same ID on every device, so the last change wins.
 */

export const preferenceId = (key: string) => derivedId('preference', key);

export type Preference<T> = {
  readonly key: string;
  readonly schema: z.ZodType<T>;
  /** Any stored value read through the schema; the default when missing or unreadable. */
  parse(value: unknown): T;
  /** The stored value, or the default. */
  load(db: ClientDb | Tx): Promise<T>;
};

/**
 * One synced preference. A value this version can't read (say, a theme from a newer device)
 * gives the default here and stays stored as it is, so the newer device still sees its own.
 */
export function definePreference<T>(key: string, schema: z.ZodType<T>, fallback: T): Preference<T> {
  preferenceKeySchema.parse(key);
  const parse = (value: unknown): T => {
    const parsed = schema.safeParse(value);
    return parsed.success ? parsed.data : fallback;
  };
  return {
    key,
    schema,
    parse,
    async load(db) {
      const row = await db
        .select({ value: preferences.value })
        .from(preferences)
        .where(and(eq(preferences.id, preferenceId(key)), live(preferences)))
        .get();
      return row ? parse(row.value) : fallback;
    },
  };
}

/** `value` as it would come back from JSON; undefined fields dropped. */
function asJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

export function preferencesRepo(deps: RepoDeps) {
  return {
    /** Checks the value with the preference's schema, then stores it for every device. */
    async save<T>(tx: Tx, preference: Preference<T>, value: T): Promise<void> {
      const checked = preference.schema.safeParse(value);
      // As JSON carries it: a field left undefined (a colour taken away) is simply not there.
      const sized = preferenceValueSchema.safeParse(asJson(value));
      if (!checked.success || !sized.success) {
        throw new ValidationError(
          'invalid_input',
          `Preference ${preference.key} was given a value it can't hold`,
        );
      }
      await upsertSynced(tx, deps, preferences, {
        id: preferenceId(preference.key),
        key: preference.key,
        value: sized.data,
      });
    },
  };
}
