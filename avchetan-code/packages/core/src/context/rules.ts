import { z } from 'zod';
import { normalizeTagPath } from '../normalize/tags';
import type { EntryWindowContext } from './window-context';

/**
 * Window context rules (docs/product/window-context.md#rules): what an app and its title give an
 * entry or an hour of screen time. When several rules give a project, the most specific one wins
 * (docs/product/screen-time-projects.md §1).
 */

/** A row of `context_rules`, as matching needs it. */
export type ContextRuleInput = {
  id: string;
  appPattern: string;
  titlePattern: string | null;
  projectId: string | null;
  tagPaths: readonly string[];
};

/**
 * How specific a match is: 1 an app and a title part, 2 a title part in any app (`*`), 3 the app
 * alone (its default project). `text_length` is how much of the title the title part matched.
 * Matches stored before v0.8.1 have neither, and keep the old outcome (the first with a project).
 */
export const ruleMatchSchema = z.object({
  rule_id: z.string(),
  project_id: z.string().nullable(),
  tag_paths: z.array(z.string()),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  text_length: z.number().int().nonnegative().optional(),
});
export type RuleMatch = z.infer<typeof ruleMatchSchema>;

export type TitlePattern =
  | { kind: 'any' }
  | { kind: 'text'; text: string }
  | { kind: 'regex'; regex: RegExp }
  | { kind: 'invalid'; message: string };

/** `/…/` is a regex (case-insensitive); anything else is text the title must contain. */
export function parseTitlePattern(pattern: string | null): TitlePattern {
  const trimmed = pattern?.trim() ?? '';
  if (trimmed === '') return { kind: 'any' };
  if (trimmed.length > 2 && trimmed.startsWith('/') && trimmed.endsWith('/')) {
    try {
      return { kind: 'regex', regex: new RegExp(trimmed.slice(1, -1), 'i') };
    } catch (error) {
      return { kind: 'invalid', message: error instanceof Error ? error.message : 'Not a pattern' };
    }
  }
  return { kind: 'text', text: trimmed.toLowerCase() };
}

/** `Code*.exe`: `*` is any run of characters, `?` one; case doesn't matter. */
export function appMatches(appPattern: string, app: string): boolean {
  const source = appPattern
    .trim()
    .split('')
    .map((char) =>
      char === '*' ? '.*' : char === '?' ? '.' : char.replace(/[\\^$.|+()[\]{}]/g, '\\$&'),
    )
    .join('');
  return source !== '' && new RegExp(`^${source}$`, 'i').test(app.trim());
}

/** A rule for any app: the pattern is only `*`s. */
function isAnyApp(appPattern: string): boolean {
  return /^\*+$/.test(appPattern.trim());
}

type TitleMatch = { length: number; project?: string };

/** How much of the title matched, and the named group `project` from a regex, if any. */
function titleMatch(pattern: TitlePattern, title: string): TitleMatch | null {
  switch (pattern.kind) {
    case 'any':
      return { length: 0 };
    case 'invalid':
      return null;
    case 'text':
      return title.toLowerCase().includes(pattern.text) ? { length: pattern.text.length } : null;
    case 'regex': {
      const match = pattern.regex.exec(title);
      if (!match) return null;
      const project = match.groups?.project?.trim();
      return { length: match[0].length, ...(project ? { project } : {}) };
    }
  }
}

/** `{project}` becomes the named part, made a tag; a path left empty is dropped. */
function ruleTags(tagPaths: readonly string[], project: string | undefined): string[] {
  return tagPaths.flatMap((path) => {
    if (path.includes('{project}') && !project) return [];
    const normalized = normalizeTagPath(path.replaceAll('{project}', project ?? ''));
    return normalized ? [normalized] : [];
  });
}

/**
 * Every enabled rule that matches, in the order given (oldest first), each with how specific it
 * is. A rule with a broken pattern never matches and never throws: capture must not fail on it.
 */
export function matchRules(
  context: EntryWindowContext | null,
  rules: readonly ContextRuleInput[],
): RuleMatch[] {
  if (!context) return [];
  const title = context.window_title ?? '';
  return rules.flatMap((rule) => {
    if (!appMatches(rule.appPattern, context.app)) return [];
    const pattern = parseTitlePattern(rule.titlePattern);
    const matched = titleMatch(pattern, title);
    if (!matched) return [];
    const level = pattern.kind === 'any' ? 3 : isAnyApp(rule.appPattern) ? 2 : 1;
    return [
      {
        rule_id: rule.id,
        project_id: rule.projectId,
        tag_paths: ruleTags(rule.tagPaths, matched.project),
        level,
        text_length: matched.length,
      },
    ];
  });
}

/**
 * The project of the most specific match: level 1, then 2, then 3; inside a level the longest
 * matched text. Matches that still disagree are a tie, which falls to the next level; with nothing
 * left there is no project (Avchetan never guesses).
 */
function mostSpecificProject(matches: readonly RuleMatch[]): string | null {
  for (const level of [1, 2, 3] as const) {
    const candidates = matches.filter((match) => match.project_id && match.level === level);
    const longest = Math.max(...candidates.map((match) => match.text_length ?? 0));
    const projects = new Set(
      candidates
        .filter((match) => (match.text_length ?? 0) === longest)
        .map((match) => match.project_id),
    );
    if (projects.size === 1) return [...projects][0] ?? null;
  }
  return null;
}

/** The project the rules give and all their tags (deduplicated). */
export function ruleOutcome(matches: readonly RuleMatch[]): {
  projectId: string | null;
  tagPaths: string[];
} {
  const withProject = matches.filter((match) => match.project_id);
  // Stored before v0.8.1: the first rule with a project (oldest first), as it was given then.
  const legacy = withProject.some((match) => match.level === undefined);
  return {
    projectId: legacy ? (withProject[0]?.project_id ?? null) : mostSpecificProject(withProject),
    tagPaths: [...new Set(matches.flatMap((match) => match.tag_paths))],
  };
}

/** The rule matches stored in an entry's context; anything malformed reads as none. */
export function ruleMatchesOf(context: Record<string, unknown>): RuleMatch[] {
  const parsed = z.array(ruleMatchSchema).safeParse(context.rule_matches);
  return parsed.success ? parsed.data : [];
}
