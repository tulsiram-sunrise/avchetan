import { z } from 'zod';
import { MAX_RECIPE_STEPS, RECIPE_DUE_DAYS, RECIPE_SHOW_DAYS, type RecipeStep } from './recipe';

/**
 * What a model answers when it is asked to teach Avchetan something (ADR-0044,
 * docs/product/teach-avchetan.md §3), also sent by a hub. Flat, with every field required, for
 * strict JSON-schema providers and small models. Never saved as it is: core turns it into a
 * draft for the person to check.
 */

/** The longest wish that can be typed. */
export const MAX_TEACH_CHARS = 500;

const STEP_KINDS = [
  'log',
  'add_task',
  'done',
  'show',
  'find',
  'open',
  'brief',
  'sync',
  'lock',
] as const satisfies readonly RecipeStep['do'][];

const LISTS = [
  'none',
  'tasks_done',
  'tasks_due',
  'tasks_overdue',
  'waiting_on',
  'entries',
] as const;

const DUE: ReadonlySet<string> = new Set(['none', ...RECIPE_DUE_DAYS]);

const stepSchema = z
  .object({
    do: z.enum(STEP_KINDS),
    text: z.string().describe('The entry, task, words or page; "" when the step takes none'),
    list: z.enum(LISTS).describe('For show: which list; otherwise "none"'),
    day: z
      .enum(['none', ...RECIPE_SHOW_DAYS])
      .describe('For add_task the due day, for show the day listed; otherwise "none"'),
    tag: z.string().describe('For show with entries: only this tag; otherwise ""'),
  })
  .refine((step) => step.do !== 'show' || step.list !== 'none', 'A list to show is missing')
  .refine((step) => step.do !== 'add_task' || DUE.has(step.day), 'A task can’t be due then');
export type TeachStep = z.infer<typeof stepSchema>;

const shortcutSchema = z.object({
  title: z.string().describe('What the activity is called'),
  category: z.string().describe('The category as the person wrote it, or ""'),
  project: z.string().describe('The project as the person wrote it, or ""'),
  tags: z.array(z.string()),
  numbers: z.array(
    z.object({ key: z.string().describe('A key from the list'), value: z.number() }),
  ),
});

export const teachReplySchema = z
  .object({
    kind: z.enum(['command', 'shortcut', 'none']),
    reason: z.string().describe('For "none": one short sentence why; otherwise ""'),
    name: z.string().describe('One word, without "/"'),
    steps: z.array(stepSchema).describe('For a command; otherwise empty'),
    shortcut: shortcutSchema.nullable().describe('For a shortcut; otherwise null'),
  })
  .refine(
    ({ kind, steps }) =>
      kind !== 'command' || (steps.length > 0 && steps.length <= MAX_RECIPE_STEPS),
    `A command has 1 to ${MAX_RECIPE_STEPS} steps`,
  )
  .refine(({ kind, shortcut }) => kind !== 'shortcut' || shortcut !== null, 'No activity');
export type TeachReply = z.infer<typeof teachReplySchema>;
