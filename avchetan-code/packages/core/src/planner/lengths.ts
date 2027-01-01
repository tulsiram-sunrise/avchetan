import type { PlanLengthSource } from '@avchetan/db';
import { meaningfulWords, sharedCount } from '../normalize/words';
import { STEP_MIN } from './minutes';

/** How long something you gave no length takes (docs/product/day-planner.md#how-long-things-take). */

export const DEFAULT_LENGTH_MIN = 30;
/** What the AI may guess; anything else is held to these. */
export const MIN_AI_LENGTH_MIN = 5;
export const MAX_AI_LENGTH_MIN = 8 * 60;
const USUAL_FROM = 5;
const USUAL_AT_LEAST = 2;
/** Half of all the words of both titles: *gym* and *gym with Ravi*, not *call Mum* and *call the bank*. */
const SIMILAR = 0.5;

/** Something done before and how long it took. */
export type LengthSample = { title: string; minutes: number };
export type Length = { lengthMin: number; lengthSource: PlanLengthSource };

const plain = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/** 0 to 1: the share of the two titles' words they have in common. */
function similarity(a: string, b: string): number {
  if (plain(a) === plain(b)) return 1;
  const [one, two] = [meaningfulWords(a), meaningfulWords(b)];
  const shared = sharedCount(one, two);
  return shared === 0 ? 0 : shared / (one.size + two.size - shared);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] ?? 0) + high) / 2;
}

const toStep = (minutes: number) => Math.max(STEP_MIN, Math.round(minutes / STEP_MIN) * STEP_MIN);

/** The median of the last five alike, newest first in `samples`; null with fewer than two. */
export function usualLength(title: string, samples: readonly LengthSample[]): number | null {
  const scored = samples.map((sample) => ({ sample, score: similarity(title, sample.title) }));
  // The same thing says more than a similar one, when there is enough of it.
  for (const least of [1, SIMILAR]) {
    const alike = scored.filter(({ score }) => score >= least).slice(0, USUAL_FROM);
    if (alike.length >= USUAL_AT_LEAST) {
      return toStep(median(alike.map(({ sample }) => sample.minutes)));
    }
  }
  return null;
}

/** The length to plan with and where it came from: yours, your usual, the AI's guess, 30 minutes. */
export function lengthFor(
  item: { title: string; given: number | null; aiGuess: number | null },
  samples: readonly LengthSample[],
): Length {
  if (item.given !== null) return { lengthMin: item.given, lengthSource: 'given' };
  const usual = usualLength(item.title, samples);
  if (usual !== null) return { lengthMin: usual, lengthSource: 'usual' };
  if (item.aiGuess !== null) {
    const held = Math.min(MAX_AI_LENGTH_MIN, Math.max(MIN_AI_LENGTH_MIN, item.aiGuess));
    return { lengthMin: toStep(held), lengthSource: 'ai' };
  }
  return { lengthMin: DEFAULT_LENGTH_MIN, lengthSource: 'default' };
}
