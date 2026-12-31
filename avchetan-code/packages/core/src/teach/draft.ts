import type { ClientStore } from '@avchetan/db/sqlite';
import {
  RECIPE_DUE_DAYS,
  type RecipeStep,
  recipeNameKey,
  type TeachReply,
  type TeachStep,
} from '@avchetan/shared';
import { type Place, rankPlaces } from '../commands/pages';
import { type CommandDraft, newShow } from '../commands/taught/draft';
import { METRIC_CHOICES } from '../normalize/metric-edit';
import { normalizeTagPath, normalizeTagSegment } from '../normalize/tags';
import { type ShortcutDraft, shortcutDraft, withRows } from '../shortcuts/draft';

/** What the AI understood, as the form shows it; `notes` say what it couldn't fill in. */
export type TeachDraft = { notes: string[] } & (
  | { kind: 'command'; draft: CommandDraft }
  | { kind: 'shortcut'; draft: ShortcutDraft }
);

const nameOf = (typed: string) => recipeNameKey(typed.trim().replace(/^\/+/, ''));

type StepOf<K extends RecipeStep['do']> = Extract<RecipeStep, { do: K }>;

function dueOf(day: TeachStep['day']): StepOf<'add_task'>['due'] {
  return RECIPE_DUE_DAYS.find((due) => due === day) ?? null;
}

function showOf({ list, day, text, tag }: TeachStep): RecipeStep {
  const step = newShow(list === 'none' ? 'tasks_done' : list);
  const when = day === 'none' ? 'today' : day;
  if (step.what === 'entries') return { ...step, when, words: text || null, tag: tag || null };
  return 'when' in step ? { ...step, when } : step;
}

function pageOf(text: string, places: readonly Place[], notes: string[]): string {
  const place = rankPlaces(text, places).at(0)?.place;
  if (!place) notes.push(`No page called “${text}”. Choose one.`);
  return place?.id ?? text;
}

function stepOf(step: TeachStep, places: readonly Place[], notes: string[]): RecipeStep {
  switch (step.do) {
    case 'log':
      return { do: 'log', text: step.text };
    case 'add_task':
      return { do: 'add_task', title: step.text, due: dueOf(step.day) };
    case 'show':
      return showOf(step);
    case 'open':
      return { do: 'open', page: pageOf(step.text, places, notes) };
    case 'done':
    case 'find':
      return { do: step.do, words: step.text };
    case 'brief':
    case 'sync':
    case 'lock':
      return { do: step.do };
  }
}

/** What this device calls things: a category's name, its slug and those merged into it. */
type Named = { name: string; id: string };
type Known = { categories: readonly Named[]; projects: readonly Named[] };

/** "Workouts" finds *Workout*, as when an entry is organized. */
function findNamed(typed: string, list: readonly Named[]): string | undefined {
  const plain = recipeNameKey(typed);
  const key = normalizeTagSegment(typed);
  const found =
    list.find(({ name }) => recipeNameKey(name) === plain) ??
    list.find(({ name }) => key !== '' && normalizeTagSegment(name) === key);
  return found?.id;
}

function categoryOf(typed: string, { categories }: Known, notes: string[]): string {
  if (!typed.trim()) return '';
  const id = findNamed(typed, categories);
  if (!id) notes.push(`You have no category called “${typed.trim()}”. Choose one below.`);
  return id ?? '';
}

function projectOf(typed: string, { projects }: Known, notes: string[]): string {
  if (!typed.trim()) return '';
  const id = findNamed(typed, projects);
  if (!id) notes.push(`You have no project called “${typed.trim()}”, so none is set.`);
  return id ?? '';
}

async function loadKnown({ repos, db }: ClientStore): Promise<Known> {
  const active = await repos.categories.listActive(db);
  const merged = await repos.categories.listMergedAliases(db);
  const open = new Set(active.map(({ id }) => id));
  return {
    categories: [
      ...active.flatMap(({ id, name, slug }) => [
        { id, name },
        { id, name: slug },
      ]),
      ...merged.filter(({ id }) => open.has(id)).map(({ id, slug }) => ({ id, name: slug })),
    ],
    projects: await repos.projects.listActive(db),
  };
}

function shortcutOf(reply: TeachReply, known: Known, notes: string[]): ShortcutDraft {
  const { shortcut } = reply;
  const draft = shortcutDraft(nameOf(reply.name));
  if (!shortcut) return draft;
  const numbers = shortcut.numbers.filter(({ key }) => METRIC_CHOICES.some((c) => c.key === key));
  if (numbers.length < shortcut.numbers.length) {
    notes.push('A number Avchetan doesn’t know was left out. Check the numbers below.');
  }
  const filled = {
    ...draft,
    title: shortcut.title.trim(),
    categoryId: categoryOf(shortcut.category, known, notes),
    projectId: projectOf(shortcut.project, known, notes),
    tags: shortcut.tags.map(normalizeTagPath).filter(Boolean).join(', '),
  };
  return withRows(
    filled,
    numbers.map(({ key, value }) => ({ key, value: String(value) })),
  );
}

/**
 * The AI's answer as a form to check: names are matched to this device's categories, projects
 * and pages here, so the model never sees them. The form's own checks run before it is saved.
 */
export async function teachDraft(
  reply: TeachReply,
  { store, places }: { store: ClientStore; places: readonly Place[] },
): Promise<TeachDraft> {
  const notes: string[] = [];
  if (reply.kind === 'command') {
    const steps = reply.steps.map((step) => stepOf(step, places, notes));
    return { kind: 'command', draft: { name: nameOf(reply.name), steps }, notes };
  }
  const draft = shortcutOf(reply, await loadKnown(store), notes);
  return { kind: 'shortcut', draft, notes };
}
