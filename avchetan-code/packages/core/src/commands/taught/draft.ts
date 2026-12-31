import {
  type CommandBody,
  commandBodySchema,
  isRecipeName,
  MAX_RECIPE_CHARS,
  MAX_RECIPE_STEPS,
  type RecipeKind,
  type RecipeStep,
  recipeNameKey,
} from '@avchetan/shared';
import { isBuiltInCommand } from '../../writes/recipe-actions';

/**
 * A command being made by hand (docs/product/teach-avchetan.md §3): its steps as in the recipe,
 * where a text not typed yet is empty. Checked here with messages that say what to do; the
 * repository checks again.
 */
export type CommandDraft = { name: string; steps: RecipeStep[] };

/** A new step of this kind, with its texts still empty. */
export function newStep(kind: RecipeStep['do']): RecipeStep {
  switch (kind) {
    case 'log':
      return { do: 'log', text: '' };
    case 'add_task':
      return { do: 'add_task', title: '', due: null };
    case 'show':
      return newShow('tasks_done');
    case 'open':
      return { do: 'open', page: 'today' };
    case 'done':
    case 'find':
      return { do: kind, words: '' };
    case 'brief':
    case 'sync':
    case 'lock':
      return { do: kind };
  }
}

type ShowStep = Extract<RecipeStep, { do: 'show' }>;

/** A `show` step for another list; the day is kept where both have one. */
export function newShow(what: ShowStep['what'], from?: ShowStep): ShowStep {
  const when = from && 'when' in from ? from.when : 'today';
  switch (what) {
    case 'tasks_done':
    case 'tasks_due':
      return { do: 'show', what, when };
    case 'tasks_overdue':
    case 'waiting_on':
      return { do: 'show', what };
    case 'entries':
      return { do: 'show', what, when, words: null, tag: null };
  }
}

/** Why this can't be the name of a command or shortcut, or null when it can. */
export function recipeNameProblem(kind: RecipeKind, typed: string): string | null {
  const name = recipeNameKey(typed);
  if (!name) return kind === 'command' ? 'Give the command a name.' : 'Type the word you will use.';
  if (!isRecipeName(name)) {
    return 'Use one word: 2 to 24 letters, digits or dashes, with at least one letter.';
  }
  if (kind === 'command' && isBuiltInCommand(name)) {
    return `Avchetan already has /${name}. Choose another name.`;
  }
  return null;
}

export type CommandCheck =
  | { ok: true; name: string; body: CommandBody }
  | {
      ok: false;
      name: string | null;
      /** By the step's place in the list. */
      steps: Record<number, string>;
      /** About the whole list. */
      list: string | null;
    };

const MISSING: Partial<Record<RecipeStep['do'], string>> = {
  log: 'Type what to log.',
  add_task: 'Type the task.',
  done: 'Type words from the task.',
  find: 'Type the words to search for.',
  open: 'Choose a page.',
};

const LEAVES = 'This step leaves the capture box, so it must be the last one.';

function stepProblem(step: RecipeStep, last: boolean): string | null {
  if (!last && (step.do === 'find' || step.do === 'open' || step.do === 'lock')) return LEAVES;
  if (commandBodySchema.safeParse({ steps: [step] }).success) return null;
  const empty = Object.values(step).some((value) => typeof value === 'string' && !value.trim());
  return (empty && MISSING[step.do]) || 'This is too long. Shorten it.';
}

/** An optional text left empty is none. */
function tidied(step: RecipeStep): RecipeStep {
  if (step.do !== 'show' || step.what !== 'entries') return step;
  return { ...step, words: step.words?.trim() || null, tag: step.tag?.trim() || null };
}

export function checkCommand(draft: CommandDraft): CommandCheck {
  const name = recipeNameProblem('command', draft.name);
  const steps = draft.steps.map(tidied);
  const problems: Record<number, string> = {};
  steps.forEach((step, index) => {
    const problem = stepProblem(step, index === steps.length - 1);
    if (problem) problems[index] = problem;
  });
  let list: string | null = null;
  if (steps.length === 0) list = 'Add at least one step.';
  if (steps.length > MAX_RECIPE_STEPS) list = `At most ${MAX_RECIPE_STEPS} steps.`;
  const body = commandBodySchema.safeParse({ steps });
  // Sync carries no bigger one, so several long steps can be too much together.
  if (body.success && JSON.stringify(body.data).length > MAX_RECIPE_CHARS) {
    list = 'The steps are too long together. Shorten some.';
  }
  if (name || list || !body.success) return { ok: false, name, steps: problems, list };
  return { ok: true, name: recipeNameKey(draft.name), body: body.data };
}
