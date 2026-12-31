import { normalizeMetrics } from '@avchetan/db';
import type { Category, ClientStore, Project, Recipe } from '@avchetan/db/sqlite';
import { readRecipe, recipeNameKey, type ShortcutBody } from '@avchetan/shared';
import { metricsText } from '../normalize/metrics-display';

/** A capture shortcut ready to use: its category and project exist (teach-avchetan.md §2). */
export type Shortcut = {
  id: string;
  name: string;
  body: ShortcutBody;
  /** Followed through merges, so it may differ from the one saved with the shortcut. */
  category: Pick<Category, 'id' | 'name'>;
  project: Pick<Project, 'id' | 'name'> | null;
};

/** A shortcut with the numbers this entry gives it. */
export type ShortcutMatch = { shortcut: Shortcut; metrics: Record<string, unknown> };

/** One word, or one word and a number: `gym`, `gym 45`, `run 5.5`. */
const SHORTCUT_TEXT = /^(\S+)(?:\s+(\d{1,9}(?:\.\d{1,4})?))?$/;

/** The text read as a shortcut's name and number; null when it can only be a normal entry. */
export function readShortcutText(text: string): { name: string; number: number | null } | null {
  const match = SHORTCUT_TEXT.exec(text.trim());
  if (!match?.[1]) return null;
  return { name: recipeNameKey(match[1]), number: match[2] ? Number(match[2]) : null };
}

/** What shortcuts point at: categories by the ID saved, followed through merges, and projects. */
export async function loadShortcutParts(store: ClientStore, db: ClientStore['db']) {
  const categories = await store.repos.categories.listResolved(db);
  const projects = await store.repos.projects.listActive(db);
  return { categories, projects };
}
type ShortcutParts = Awaited<ReturnType<typeof loadShortcutParts>>;

/** Null for one from a newer version, or whose category or project was archived or deleted. */
export function resolveShortcut(
  row: Pick<Recipe, 'id' | 'name' | 'kind' | 'body'>,
  { categories, projects }: ShortcutParts,
): Shortcut | null {
  const read = readRecipe(row.kind, row.body);
  if (read?.kind !== 'shortcut') return null;
  const { body } = read;
  const category = categories.find(({ id }) => id === body.categoryId)?.resolved;
  if (!category || category.archivedAt || category.deletedAt) return null;
  const project = projects.find(({ id }) => id === body.projectId) ?? null;
  if (body.projectId && !project) return null;
  return { id: row.id, name: row.name, body, category, project };
}

/** The shortcuts that are on and can run; the word of any other is a normal entry. */
export async function loadShortcuts(
  store: ClientStore,
  db: ClientStore['db'] = store.db,
): Promise<Shortcut[]> {
  const rows = (await store.repos.recipes.list(db)).filter(
    (recipe) => recipe.kind === 'shortcut' && recipe.enabled,
  );
  if (rows.length === 0) return [];
  const parts = await loadShortcutParts(store, db);
  return rows.flatMap((row) => resolveShortcut(row, parts) ?? []);
}

/** The shortcut the whole text is, if any. A number it has no use for makes a normal entry. */
export function matchShortcut(text: string, shortcuts: readonly Shortcut[]): ShortcutMatch | null {
  const typed = readShortcutText(text);
  const shortcut = typed && shortcuts.find(({ name }) => name === typed.name);
  if (!shortcut) return null;
  const { metrics, numberMetric } = shortcut.body;
  if (typed.number === null) return { shortcut, metrics };
  if (!numberMetric) return null;
  const checked = normalizeMetrics({ ...metrics, [numberMetric]: typed.number });
  return checked.issues.length > 0 ? null : { shortcut, metrics: checked.metrics };
}

/** What Enter will save: *Workout · Duration: 45 min · Health*. */
export function shortcutText({ shortcut, metrics }: ShortcutMatch): string {
  const { body, category, project } = shortcut;
  const tags = body.tagPaths.map((path) => `#${path}`).join(' ');
  return [body.title, metricsText(metrics), category.name, project?.name, tags]
    .filter(Boolean)
    .join(' · ');
}
