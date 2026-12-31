import { recipeNameKey, type ShortcutBody, shortcutBodySchema } from '@avchetan/shared';
import { recipeNameProblem } from '../commands/taught/draft';
import {
  applyMetricRows,
  type MetricRow,
  type MetricRowProblem,
  metricRows,
} from '../normalize/metric-edit';
import { normalizeTagPath } from '../normalize/tags';

/** A shortcut being made by hand (docs/product/teach-avchetan.md §2), as typed. */
export type ShortcutDraft = {
  name: string;
  title: string;
  categoryId: string;
  /** Empty for none. */
  projectId: string;
  /** Comma-separated. */
  tags: string;
  rows: MetricRow[];
  /** The number a typed one replaces; empty for none. */
  numberMetric: string;
};

export function shortcutDraft(name = '', body?: ShortcutBody): ShortcutDraft {
  return {
    name,
    title: body?.title ?? '',
    categoryId: body?.categoryId ?? '',
    projectId: body?.projectId ?? '',
    tags: body?.tagPaths.join(', ') ?? '',
    rows: body ? metricRows(body.metrics) : [],
    numberMetric: body?.numberMetric ?? '',
  };
}

/** New rows: the first number added is the one a typed number changes, and a changed row stays it. */
export function withRows(draft: ShortcutDraft, rows: MetricRow[]): ShortcutDraft {
  const before = draft.rows;
  const has = rows.some((row) => row.key === draft.numberMetric);
  if (before.length > 0 && has) return { ...draft, rows };
  const index = before.length === 0 ? 0 : before.findIndex((r) => r.key === draft.numberMetric);
  const same = before.length === 0 || rows.length === before.length;
  return { ...draft, rows, numberMetric: (same && rows[index]?.key) || '' };
}

export type ShortcutProblems = {
  name: string | null;
  title: string | null;
  category: string | null;
  rows: MetricRowProblem[];
  number: string | null;
};
export type ShortcutCheck =
  | { ok: true; name: string; body: ShortcutBody }
  | { ok: false; problems: ShortcutProblems };

function titleProblem(title: string): string | null {
  if (!title.trim()) return 'Type what the activity is called.';
  return shortcutBodySchema.shape.title.safeParse(title).success
    ? null
    : 'This is too long. Shorten it.';
}

/** `original` is the body being changed: what the form can't show (exercises) is kept. */
export function checkShortcut(draft: ShortcutDraft, original?: ShortcutBody): ShortcutCheck {
  const applied = applyMetricRows(original?.metrics ?? {}, draft.rows);
  const metrics = applied.ok ? applied.metrics : {};
  const missingNumber =
    applied.ok && draft.numberMetric !== '' && typeof metrics[draft.numberMetric] !== 'number';
  const problems: ShortcutProblems = {
    name: recipeNameProblem('shortcut', draft.name),
    title: titleProblem(draft.title),
    category: draft.categoryId ? null : 'Choose a category.',
    rows: applied.ok ? [] : applied.problems,
    number: missingNumber
      ? 'Give that number its usual value above, or choose that a number changes nothing.'
      : null,
  };
  const tagPaths = draft.tags.split(',').map(normalizeTagPath).filter(Boolean);
  const body = shortcutBodySchema.safeParse({
    title: draft.title,
    categoryId: draft.categoryId,
    projectId: draft.projectId || null,
    tagPaths: [...new Set(tagPaths)],
    metrics,
    numberMetric: draft.numberMetric || null,
  });
  const { rows, ...single } = problems;
  if (!body.success || rows.length > 0 || Object.values(single).some((each) => each !== null)) {
    return { ok: false, problems };
  }
  return { ok: true, name: recipeNameKey(draft.name), body: body.data };
}
