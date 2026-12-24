import { z } from 'zod';
import type { ClientDb, Tx } from '../database';
import type { Entity } from '../repos/entities';
import { defineSetting } from '../settings';

/** Names that may be the same person, and the pairs the user said are different. */

export type DuplicatePair = { a: Entity; b: Entity };

/** Whether two normalized names differ by at most one edit (insert, delete or substitute). */
function oneEditApart(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) {
      i++;
      j++;
      continue;
    }
    edits++;
    if (edits > 1) return false;
    if (short.length === long.length) i++;
    j++;
  }
  return edits + (long.length - j) <= 1;
}

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

/**
 * Likely the same person: one name is the first word(s) of the other (`rahul` / `rahul sharma`),
 * or the names are one letter apart (`priya` / `pria`, names of 4+ letters). Pairs in
 * `dismissed` (keys from `duplicatePairKey`) are left out.
 */
export function duplicateSuggestions(
  people: readonly Entity[],
  dismissed: ReadonlySet<string> = new Set(),
): DuplicatePair[] {
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i] as Entity;
      const b = people[j] as Entity;
      if (a.kind !== b.kind || dismissed.has(pairKey(a.id, b.id))) continue;
      const [x, y] = [a.normalizedName, b.normalizedName];
      const prefix = y.startsWith(`${x} `) || x.startsWith(`${y} `);
      const typo = Math.min(x.length, y.length) >= 4 && oneEditApart(x, y);
      if (prefix || typo) pairs.push(x.length <= y.length ? { a, b } : { a: b, b: a });
    }
  }
  return pairs;
}

export const duplicatePairKey = (a: string, b: string) => pairKey(a, b);

/** Client-local, not synced: pairs the user said are different people ("No"). */
export const DISMISSED_PAIRS_SETTING = defineSetting(
  'people.dismissedPairs',
  z.array(z.string()),
  [],
);

export async function loadDismissedPairs(db: ClientDb): Promise<Set<string>> {
  return new Set(await DISMISSED_PAIRS_SETTING.load(db));
}

export async function dismissPair(tx: Tx, pair: { a: string; b: string }, now: string) {
  const pairs = await loadDismissedPairs(tx);
  pairs.add(pairKey(pair.a, pair.b));
  await DISMISSED_PAIRS_SETTING.save(tx, [...pairs], now);
}
