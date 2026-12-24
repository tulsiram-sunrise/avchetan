import { ValidationError } from '@avchetan/shared';

/**
 * A project's **Recognised by** words (docs/product/screen-time-projects.md §2): found in any
 * window's title, they give that project. Each is stored as a window rule for any app (`*`) with
 * the word as its title part, so it syncs, shows under Settings → Rules, and is matched by
 * matchRules at level 2, with no migration.
 */

export const MIN_RECOGNITION_WORD = 3;
export const MAX_RECOGNITION_WORD = 60;

/** The parts of a `context_rules` row these words need. */
export type RecognitionRuleInput = {
  id: string;
  appPattern: string;
  titlePattern: string | null;
  projectId: string | null;
  tagPaths: readonly string[];
  enabled: boolean;
};

const key = (word: string) => word.toLowerCase();
const wordOf = (rule: RecognitionRuleInput) => rule.titlePattern?.trim() ?? '';

/**
 * Words typed as `avchetan, avchetan-app`: commas or new lines separate them, spaces inside one
 * are kept (single), and a repeat (case ignored) is dropped. Slashes around a word are dropped, so
 * a word is never read as a pattern.
 */
export function parseRecognitionWords(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((part) =>
      part
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\/+|\/+$/g, '')
        .trim(),
    )
    .filter((word) => {
      if (word === '' || seen.has(key(word))) return false;
      seen.add(key(word));
      return true;
    });
}

/** Throws `invalid_name` for a word too short to be told apart, or too long. */
export function checkRecognitionWords(words: readonly string[]): void {
  for (const word of words) {
    if (word.length < MIN_RECOGNITION_WORD) {
      throw new ValidationError(
        'invalid_name',
        `"${word}" is too short: a word needs at least ${MIN_RECOGNITION_WORD} characters`,
      );
    }
    if (word.length > MAX_RECOGNITION_WORD) {
      throw new ValidationError(
        'invalid_name',
        `A word can have at most ${MAX_RECOGNITION_WORD} characters`,
      );
    }
  }
}

/** A rule that is a recognition word: any app, a plain title part, a project and no tags. */
export function isRecognitionRule(rule: RecognitionRuleInput): boolean {
  const title = rule.titlePattern?.trim() ?? '';
  return (
    rule.appPattern.trim() === '*' &&
    title !== '' &&
    !(title.length > 2 && title.startsWith('/') && title.endsWith('/')) &&
    rule.projectId !== null &&
    rule.tagPaths.length === 0
  );
}

/** A project's words, in the order they were added (rules come oldest first). */
export function recognitionWordsOf(
  rules: readonly RecognitionRuleInput[],
  projectId: string,
): string[] {
  return rules
    .filter((rule) => isRecognitionRule(rule) && rule.projectId === projectId)
    .map(wordOf);
}

export type RecognitionWordsPlan = {
  add: string[];
  /** Rules of words no longer listed. */
  removeIds: string[];
  /** Rules of listed words that were turned off under Settings → Rules. */
  enableIds: string[];
  /** A word another project already has: two projects can't share one. */
  taken: { word: string; projectId: string } | null;
};

/** What saving `words` as a project's words changes. */
export function planRecognitionWords(
  rules: readonly RecognitionRuleInput[],
  projectId: string,
  words: readonly string[],
): RecognitionWordsPlan {
  const wanted = new Set(words.map(key));
  const recognition = rules.filter(isRecognitionRule);
  const mine = recognition.filter((rule) => rule.projectId === projectId);
  const mineByWord = new Map(mine.map((rule) => [key(wordOf(rule)), rule]));
  const other = recognition.find(
    (rule) => rule.projectId !== projectId && wanted.has(key(wordOf(rule))),
  );
  return {
    add: words.filter((word) => !mineByWord.has(key(word))),
    removeIds: mine.filter((rule) => !wanted.has(key(wordOf(rule)))).map((rule) => rule.id),
    enableIds: mine
      .filter((rule) => !rule.enabled && wanted.has(key(wordOf(rule))))
      .map((rule) => rule.id),
    taken: other ? { word: wordOf(other), projectId: other.projectId ?? '' } : null,
  };
}
