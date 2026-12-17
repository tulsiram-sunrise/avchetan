/**
 * An answer's parts: what the entries say (`you_wrote`) and the model's own reading
 * (`looks_like`), from the labels analysis.v2 asks for. `null` is text with no label before it.
 */
export type AnswerPartKind = 'you_wrote' | 'looks_like';
export type AnswerPart = { kind: AnswerPartKind | null; text: string };

/**
 * A label counts only at the start of a line and with its colon: "it looks like: …" in the
 * middle of a sentence, or "It looks like you ran" without one, is the answer's own words.
 */
const LABEL = /^[ \t]*[-*•]?[ \t]*(you wrote|it looks like)[ \t]*:[ \t]*/gim;

/** What a model writes under a label when it has nothing to say there (it was asked to leave it out). */
const NOTHING = /^(none|nothing|null|n\/a|no reading|-|—)\.?$/i;

/** Text a model wrote for "nothing here": "None.", "null", "-". */
export const saysNothing = (text: string): boolean => NOTHING.test(text.trim());

/**
 * Splits an answer at its labels, in any case, also while it is still arriving. An answer with no
 * labels (a model that ignored the rule, or one code made) comes back as one unlabelled part, to
 * be shown as it came. A part with nothing in it, or "None.", is left out.
 */
export function answerParts(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let kind: AnswerPartKind | null = null;
  let from = 0;
  const add = (end: number) => {
    const text = answer.slice(from, end).trim();
    if (text && !NOTHING.test(text)) parts.push({ kind, text });
  };
  for (const match of answer.matchAll(LABEL)) {
    add(match.index);
    kind = match[1]?.toLowerCase() === 'you wrote' ? 'you_wrote' : 'looks_like';
    from = match.index + match[0].length;
  }
  add(answer.length);
  return parts;
}

/**
 * How the daily brief and the weekly review mark the model's reading in their saved `notes`
 * (v0.7.0 Day 5). Saved text, so it never changes with a prompt version.
 */
export const NOTES_LOOKS_LIKE = 'It looks like:';

/** The headings both apps show over the parts; the labels stay in English, like the app. */
export const ANSWER_PART_HEADINGS: Record<AnswerPartKind, string> = {
  you_wrote: 'You wrote',
  looks_like: 'It looks like',
};
