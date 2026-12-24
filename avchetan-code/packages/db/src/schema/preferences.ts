import { z } from 'zod';

/**
 * What a synced preference row may hold (ADR-0040), checked by the repository when written and by
 * sync when received. Each key's own schema is applied when the value is read, so a value from a
 * newer device passes on untouched.
 */

/** Lowercase and dotted, like settings' keys: `appearance.theme`. */
export const preferenceKeySchema = z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/, 'Expected a key');

/** A preference is a small choice; anything longer as JSON is refused. */
export const MAX_PREFERENCE_CHARS = 4096;

export const preferenceValueSchema = z
  .json()
  .refine((value) => JSON.stringify(value).length <= MAX_PREFERENCE_CHARS, 'Preference too big');
