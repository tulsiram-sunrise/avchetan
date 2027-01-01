import { z } from 'zod';
import { NOTES_LOOKS_LIKE, saysNothing } from './answer-parts';

/** How a daily brief is kept in its activity's `notes`, and read back (docs/product/daily-brief.md). */

export const briefTextSchema = z.object({
  wentWell: z.string().min(1).max(400),
  needsAttention: z.string().min(1).max(400).nullable(),
  /** The model's own reading, shown under "It looks like"; null when it has none (prompt v4). */
  observation: z.string().min(1).max(400).nullable(),
});
export type BriefText = z.infer<typeof briefTextSchema>;

/**
 * The labels each line of a brief's `notes` starts with since v0.7.0, so a brief without an
 * observation can't be read as one with it. They stay in English, like the app.
 */
const BRIEF_LABELS = {
  wentWell: 'Went well:',
  needsAttention: 'Needs attention:',
  observation: NOTES_LOOKS_LIKE,
} as const satisfies Record<keyof BriefText, string>;
type BriefPart = keyof typeof BRIEF_LABELS;

/**
 * The day's screen time line, written by the app (never the model) and shown under its own
 * heading (v0.8.0 Day 8). It syncs with the brief, so it never names an app.
 */
export const ON_SCREEN_LABEL = 'On screen:';
export const ON_SCREEN_HEADING = 'On screen';

/** A brief as read back: the model's parts, and the app's own screen-time line. */
export type ParsedBrief = BriefText & { onScreen: string | null };

/**
 * The brief's `notes`: one labelled line per part, parts with nothing to say left out, then
 * the app's screen-time line when the day has one.
 */
export function briefNotes(text: BriefText, onScreen: string | null = null): string {
  const lines = (Object.keys(BRIEF_LABELS) as BriefPart[]).flatMap((part) => {
    const line = text[part];
    // A model sometimes writes "null" or "None." for a part it has nothing for.
    if (line === null || (part !== 'wentWell' && saysNothing(line))) return [];
    return [`${BRIEF_LABELS[part]} ${line.replace(/\s+/g, ' ').trim()}`];
  });
  if (onScreen) lines.push(`${ON_SCREEN_LABEL} ${onScreen}`);
  return lines.join('\n');
}

/** A labelled brief (v0.7.0 on), or null when a line has no label (an older or edited one). */
function labelledBrief(lines: readonly string[]): ParsedBrief | null {
  const found: Partial<Record<BriefPart, string>> = {};
  let onScreen: string | null = null;
  for (const line of lines) {
    if (line.startsWith(ON_SCREEN_LABEL) && onScreen === null) {
      onScreen = line.slice(ON_SCREEN_LABEL.length).trim() || null;
      continue;
    }
    const part = (Object.keys(BRIEF_LABELS) as BriefPart[]).find((key) =>
      line.startsWith(BRIEF_LABELS[key]),
    );
    if (!part || found[part] !== undefined) return null;
    found[part] = line.slice(BRIEF_LABELS[part].length).trim();
  }
  if (!found.wentWell) return null;
  return {
    wentWell: found.wentWell,
    needsAttention: found.needsAttention || null,
    observation: found.observation || null,
    onScreen,
  };
}

/**
 * Reads `notes` back. Briefs made before v0.7.0 have no labels: two lines are Went well and the
 * observation, three have Needs attention in the middle (before prompt v3 they were Moved
 * forward and Friction, read under the new names). Anything else (an edited brief) shows as
 * plain lines.
 */
export function parseBriefNotes(notes: string | null): ParsedBrief | { lines: string[] } {
  const lines = (notes ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const labelled = labelledBrief(lines);
  if (labelled) return labelled;
  const [first, second, third] = lines;
  if (lines.length === 2 && first && second) {
    return { wentWell: first, needsAttention: null, observation: second, onScreen: null };
  }
  if (lines.length === 3 && first && second && third) {
    return { wentWell: first, needsAttention: second, observation: third, onScreen: null };
  }
  return { lines };
}
