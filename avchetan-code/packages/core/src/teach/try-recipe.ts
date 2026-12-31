import type { ClientStore } from '@avchetan/db/sqlite';
import type { LocalDate, RecipeBody, RecipeStep, TimeZone } from '@avchetan/shared';
import type { Place } from '../commands/pages';
import { fill, hasBlank } from '../commands/taught/plan';
import { type ShownList, showList } from '../commands/taught/show';
import { lookedUp, prepareStep, type TaughtDeps } from '../commands/taught/steps';
import { createUndoStack } from '../commands/undo';
import {
  loadShortcutParts,
  matchShortcut,
  resolveShortcut,
  shortcutText,
} from '../shortcuts/match';

/** What a recipe would do now, for *Try it* (docs/product/teach-avchetan.md §3). */
export type Tried = {
  lines: { text: string; list?: ShownList }[];
  /** Why it would do nothing. */
  problem: string | null;
};

export type TryDeps = {
  store: ClientStore;
  today: () => LocalDate;
  timeZone: () => TimeZone;
  device: string;
  places: readonly Place[];
};

/** Whether trying this needs words typed after the command's name. */
export const needsWords = (recipe: RecipeBody): boolean =>
  recipe.kind === 'command' && recipe.body.steps.some(hasBlank);

const never = () => {
  throw new Error('Trying a recipe runs nothing');
};

/** Steps are checked with the code that runs them, but nothing here can run one. */
function checkingDeps({ store, today, timeZone, device, places }: TryDeps): TaughtDeps {
  return {
    write: { store, today, textSource: 'desktop_text' },
    words: { device, syncPlace: '' },
    today,
    timeZone,
    open: { platform: device === 'phone' ? 'phone' : 'pc', places, open: never },
    undo: createUndoStack(),
    makeBrief: never,
    syncNow: never,
    openDays: never,
    openSearch: never,
    changed: never,
    captured: never,
    lockNow: never,
  };
}

async function trySteps(deps: TryDeps, steps: readonly RecipeStep[]): Promise<Tried> {
  const checking = checkingDeps(deps);
  const openTasks = await deps.store.queries.openTasks(deps.store.db);
  const lines: Tried['lines'] = [];
  for (const step of steps) {
    const result = prepareStep(checking, step, openTasks);
    if (result.kind === 'error') return { lines: [], problem: result.message };
    if (result.kind === 'pick') {
      const titles = result.tasks.map(({ title }) => `“${title}”`).join(', ');
      lines.push({ text: `Ask which task to mark done: ${titles}` });
    } else if (step.do === 'show') {
      const { store, today, timeZone } = deps;
      const list = await showList(lookedUp(step), { store, today: today(), timeZone: timeZone() });
      lines.push({ text: result.step.text, list });
    } else lines.push({ text: result.step.text });
  }
  return { lines, problem: null };
}

/**
 * What would happen now, changing nothing. `typed` is the words after a command's name, or for
 * a shortcut the whole entry.
 */
export async function tryRecipe(
  deps: TryDeps,
  recipe: RecipeBody & { name: string },
  typed: string,
): Promise<Tried> {
  if (recipe.kind === 'command') {
    const words = typed.trim();
    if (!words && needsWords(recipe)) {
      return { lines: [], problem: `Type what you would write after /${recipe.name}` };
    }
    return trySteps(
      deps,
      recipe.body.steps.map((step) => fill(step, words)),
    );
  }
  const parts = await loadShortcutParts(deps.store, deps.store.db);
  const shortcut = resolveShortcut({ id: '', ...recipe }, parts);
  const match = shortcut && matchShortcut(typed, [shortcut]);
  if (match) return { lines: [{ text: `Log ${shortcutText(match)}` }], problem: null };
  return { lines: [], problem: 'This would be saved as a normal entry, for the AI to organize' };
}
