import type { Recipe, Task } from '@avchetan/db/sqlite';
import {
  AppError,
  createLogger,
  RECIPE_BLANK,
  type RecipeStep,
  readRecipe,
  recipeNameKey,
  toAppError,
} from '@avchetan/shared';
import type { CommandOutcome, CommandPlan, PlannedRun } from '../handlers';
import type { ParsedCommand } from '../parse';
import { finishTask, prepareStep, type ReadyStep, type StepResult, type TaughtDeps } from './steps';

const log = createLogger('taught');

/** The user's own command this text names: a built-in one wins, a learned word doesn't. */
export function findTaught(parsed: ParsedCommand, recipes: readonly Recipe[]): Recipe | undefined {
  if (parsed.command && !parsed.viaAlias) return undefined;
  const name = recipeNameKey(parsed.word);
  return recipes.find(
    (recipe) => recipe.kind === 'command' && recipe.enabled && recipe.name === name,
  );
}

/** Puts what was typed after the name into the step's blanks, as plain text. */
export function fill(step: RecipeStep, words: string): RecipeStep {
  const put = (text: string) => text.replaceAll(RECIPE_BLANK, () => words);
  return Object.fromEntries(
    Object.entries(step).map(([key, value]) => [
      key,
      typeof value === 'string' ? put(value) : value,
    ]),
  ) as RecipeStep;
}

export const hasBlank = (step: RecipeStep) =>
  Object.values(step).some((value) => typeof value === 'string' && value.includes(RECIPE_BLANK));

/** Undoes changes newest first. One that fails stays in `changes`, so a retry goes on from it. */
async function takeBack(changes: (() => Promise<void>)[]): Promise<void> {
  for (let undo = changes.at(-1); undo; undo = changes.at(-1)) {
    try {
      await undo();
    } catch (thrown) {
      // Deleted by hand since: nothing left to take back, and it mustn't hold up the others.
      if (toAppError(thrown).code !== 'not_found') throw thrown;
    }
    changes.pop();
  }
}

/** One entry on the undo list for everything the command changed. */
function rememberChanges(deps: TaughtDeps, name: string, changes: (() => Promise<void>)[]) {
  if (changes.length === 0) return null;
  const undo = async () => {
    await takeBack(changes);
    deps.changed();
    return `Took back /${name}`;
  };
  deps.undo.push({ label: `take back /${name}`, undo });
  return undo;
}

/** A step that changes nothing here (a sync, a page) must not cost the changes before it. */
async function runHarmless(step: ReadyStep): Promise<StepResult> {
  try {
    return await step.run();
  } catch (thrown) {
    const { code, message } = toAppError(thrown);
    log.warn('step failed', { code });
    return { message: `${step.text}: ${message}` };
  }
}

/** The changes before a failed one are taken back, so a command never stays half done. */
async function failed(
  deps: TaughtDeps,
  name: string,
  changes: (() => Promise<void>)[],
  cause: unknown,
): Promise<AppError> {
  log.warn('change failed, taking the others back', { code: toAppError(cause).code });
  let message = `/${name} didn’t work, so nothing was changed`;
  try {
    await takeBack(changes);
  } catch (thrown) {
    log.warn('could not take everything back', { code: toAppError(thrown).code });
    // What is left stays on the undo list, for `/undo` to try again.
    rememberChanges(deps, name, changes);
    message = `/${name} stopped partway. Type /undo to take back what it did`;
  }
  deps.changed();
  return new AppError('recipe_failed', message, { cause });
}

function runnerFor(deps: TaughtDeps, name: string, steps: readonly ReadyStep[]) {
  return async (): Promise<CommandOutcome> => {
    const changes: (() => Promise<void>)[] = [];
    const runChange = async (step: ReadyStep): Promise<StepResult> => {
      try {
        const result = await step.run();
        if (result.undo) changes.push(result.undo);
        // Told at once, so a sync or brief that follows already has the change.
        deps.changed();
        return result;
      } catch (thrown) {
        throw await failed(deps, name, changes, thrown);
      }
    };
    const results: StepResult[] = [];
    for (const step of steps) {
      results.push(step.changes ? await runChange(step) : await runHarmless(step));
    }
    log.info('ran', { steps: steps.length, changes: changes.length });
    const messages = results.flatMap(({ message }) => message ?? []);
    const lists = results.flatMap(({ list }) => list ?? []);
    return {
      message: messages.join(' · ') || `/${name}`,
      undo: rememberChanges(deps, name, changes),
      ...(lists.length > 0 ? { lists } : {}),
    };
  };
}

function plannedRun(deps: TaughtDeps, name: string, steps: readonly ReadyStep[]): PlannedRun {
  const [first] = steps;
  const changing = steps.filter((step) => step.changes).length;
  return {
    label: steps.length === 1 && first ? first.text : `/${name}`,
    steps: steps.map(({ text, stays, changes }) => ({
      text: stays && changing > 0 ? `${text} (Undo doesn’t take this back)` : text,
      changes,
    })),
    confirm: changing > 1,
    run: runnerFor(deps, name, steps),
  };
}

type Checked =
  | { kind: 'ready'; steps: ReadyStep[] }
  /** The step at `at` fits several tasks. */
  | { kind: 'pick'; steps: ReadyStep[]; at: number; tasks: Task[] }
  | { kind: 'error'; code: string; message: string };

/** Every step checked before the first write: one that can't run stops them all. */
function check(
  deps: TaughtDeps,
  steps: readonly RecipeStep[],
  openTasks: readonly Task[],
): Checked {
  const prepared: ReadyStep[] = [];
  let pick: { at: number; tasks: Task[] } | null = null;
  for (const step of steps) {
    const result = prepareStep(deps, step, openTasks);
    if (result.kind === 'error') return result;
    if (result.kind === 'ready') {
      prepared.push(result.step);
      continue;
    }
    if (pick) {
      const message = 'Two of its steps fit several tasks. Use more of a task’s words in them';
      return { kind: 'error', code: 'command_no_match', message };
    }
    pick = { at: prepared.length, tasks: result.tasks };
  }
  return pick ? { kind: 'pick', steps: prepared, ...pick } : { kind: 'ready', steps: prepared };
}

/**
 * What Enter does for one of the user's own commands (docs/product/teach-avchetan.md §1). The
 * body is checked again here, since it may have come through sync (ADR-0044).
 */
export function planTaught(
  deps: TaughtDeps,
  recipe: Pick<Recipe, 'kind' | 'name' | 'body'>,
  words: string,
  openTasks: readonly Task[],
): CommandPlan {
  const { name } = recipe;
  const read = readRecipe(recipe.kind, recipe.body);
  if (read?.kind !== 'command') {
    const message = `Update Avchetan on this ${deps.words.device} to use /${name}`;
    return { kind: 'error', code: 'recipe_needs_update', message };
  }
  const { steps } = read.body;
  if (!words && steps.some(hasBlank)) {
    return { kind: 'hint', text: `Type what to fill in after /${name}` };
  }
  const checked = check(
    deps,
    steps.map((step) => fill(step, words)),
    openTasks,
  );
  if (checked.kind === 'error') return checked;
  if (checked.kind === 'ready') return { kind: 'run', ...plannedRun(deps, name, checked.steps) };
  const { steps: others, at, tasks } = checked;
  return {
    kind: 'choose',
    pick: 'task',
    label: 'Several tasks match. ↑↓ to pick the one to mark done, then Enter',
    options: tasks.map((task) => ({
      ...plannedRun(deps, name, [
        ...others.slice(0, at),
        finishTask(deps, task),
        ...others.slice(at),
      ]),
      key: task.id,
      label: task.title,
    })),
  };
}
