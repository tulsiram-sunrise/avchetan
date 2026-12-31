import { z } from 'zod';
import { REPEAT_WEEKDAYS } from './repeat-rule';

/**
 * What a taught command or shortcut may hold (ADR-0044, docs/product/teach-avchetan.md): a closed
 * list of things the app already does, never code. Checked when a model answers, when it is saved
 * and each time it runs, since it may have come through sync. Objects are strict: a recipe with a
 * step or field from a newer version doesn't parse, so it never runs in part.
 */

export const RECIPE_KINDS = ['command', 'shortcut'] as const;
export type RecipeKind = (typeof RECIPE_KINDS)[number];

/** The one blank: replaced, as plain text, by what is typed after the command's name. */
export const RECIPE_BLANK = '{words}';

export const MAX_RECIPE_STEPS = 8;
/** A body longer than this as JSON is refused, on this device and in sync. */
export const MAX_RECIPE_CHARS = 4096;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Days are relative, worked out from the local date at each run. */
export const RECIPE_DUE_DAYS = ['today', 'tomorrow', ...REPEAT_WEEKDAYS] as const;
export const RECIPE_SHOW_DAYS = [
  'today',
  'yesterday',
  'tomorrow',
  'last_7_days',
  ...REPEAT_WEEKDAYS,
] as const;

const showSchema = z.discriminatedUnion('what', [
  z.strictObject({
    do: z.literal('show'),
    what: z.enum(['tasks_done', 'tasks_due']),
    when: z.enum(RECIPE_SHOW_DAYS),
  }),
  z.strictObject({ do: z.literal('show'), what: z.enum(['tasks_overdue', 'waiting_on']) }),
  z.strictObject({
    do: z.literal('show'),
    what: z.literal('entries'),
    when: z.enum(RECIPE_SHOW_DAYS),
    words: text(200).nullable(),
    tag: text(200).nullable(),
  }),
]);

export const recipeStepSchema = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('log'), text: text(1000) }),
  z.strictObject({
    do: z.literal('add_task'),
    title: text(200),
    due: z.enum(RECIPE_DUE_DAYS).nullable(),
  }),
  z.strictObject({ do: z.literal('done'), words: text(200) }),
  showSchema,
  z.strictObject({ do: z.literal('find'), words: text(200) }),
  /** A page's ID or name; each app looks it up, as `/open` does. */
  z.strictObject({ do: z.literal('open'), page: text(60) }),
  z.strictObject({ do: z.literal('brief') }),
  z.strictObject({ do: z.literal('sync') }),
  z.strictObject({ do: z.literal('lock') }),
]);
export type RecipeStep = z.infer<typeof recipeStepSchema>;

/** Steps that leave the capture box: only the last one may. */
const LEAVES_THE_BOX: ReadonlySet<RecipeStep['do']> = new Set(['find', 'open', 'lock']);

export const commandBodySchema = z.strictObject({
  steps: z
    .array(recipeStepSchema)
    .min(1)
    .max(MAX_RECIPE_STEPS)
    .refine(
      (steps) => steps.slice(0, -1).every((step) => !LEAVES_THE_BOX.has(step.do)),
      'A step that leaves the capture box must be the last one',
    ),
});
export type CommandBody = z.infer<typeof commandBodySchema>;

/** One activity's values. Metrics are checked against the registry by the repository. */
export const shortcutBodySchema = z
  .strictObject({
    title: text(200),
    categoryId: z.uuid(),
    projectId: z.uuid().nullable(),
    tagPaths: z.array(text(200)).max(20),
    metrics: z.record(z.string(), z.json()),
    /** The metric a typed number replaces (`gym 45`); null when none does. */
    numberMetric: z.string().nullable(),
  })
  .refine(
    (body) => body.numberMetric === null || typeof body.metrics[body.numberMetric] === 'number',
    'The metric a typed number replaces must be one of its numbers',
  );
export type ShortcutBody = z.infer<typeof shortcutBodySchema>;

export type RecipeBody =
  | { kind: 'command'; body: CommandBody }
  | { kind: 'shortcut'; body: ShortcutBody };

/** A stored recipe's body, or null when this version can't read it (a newer device made it). */
export function readRecipe(kind: string, body: unknown): RecipeBody | null {
  if (kind === 'command') {
    const parsed = commandBodySchema.safeParse(body);
    return parsed.success ? { kind, body: parsed.data } : null;
  }
  if (kind === 'shortcut') {
    const parsed = shortcutBodySchema.safeParse(body);
    return parsed.success ? { kind, body: parsed.data } : null;
  }
  return null;
}

/**
 * A name as stored and compared: `Gym ` and `gym` are one. Composed (NFC), so the same letters
 * typed on two keyboards match.
 */
export function recipeNameKey(name: string): string {
  return name.normalize('NFC').trim().toLowerCase();
}

export const MAX_RECIPE_NAME_CHARS = 24;

/** Combining marks count as part of a word: Hindi's vowel signs are marks, not letters. */
const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}-]{1,23}$/u;

/** One word of 2 to 24 letters, digits or dashes, with a letter in it: `45` stays an entry. */
export function isRecipeName(name: string): boolean {
  return name === recipeNameKey(name) && NAME.test(name) && /\p{L}/u.test(name);
}
