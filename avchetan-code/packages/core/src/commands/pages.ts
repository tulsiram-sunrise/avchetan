/**
 * Every page both apps can open by name (docs/product/new-look.md §3): `/open`, the short
 * commands and the AI's readings all use this list. Each app adds its own Settings tabs and
 * says where each page is; a page one app lacks is named so it can say where it is.
 */
export const PAGES = [
  { id: 'today', name: 'Today', words: ['days', 'home', 'timeline'], on: ['pc', 'phone'] },
  { id: 'tasks', name: 'Tasks', words: ['todo', 'todos'], on: ['pc', 'phone'] },
  { id: 'routines', name: 'Routines', words: ['chores', 'habits'], on: ['pc', 'phone'] },
  { id: 'people', name: 'People', words: ['promises'], on: ['pc', 'phone'] },
  { id: 'review', name: 'Review', words: ['week', 'weekly'], on: ['pc'] },
  { id: 'trends', name: 'Trends', words: ['charts', 'numbers'], on: ['pc', 'phone'] },
  { id: 'screen-time', name: 'Screen time', words: ['apps'], on: ['pc', 'phone'] },
  { id: 'projects', name: 'Projects', words: [], on: ['pc', 'phone'] },
  { id: 'tags', name: 'Tags', words: [], on: ['pc', 'phone'] },
  { id: 'categories', name: 'Categories', words: [], on: ['pc'] },
  { id: 'search', name: 'Search', words: ['find'], on: ['pc', 'phone'] },
  { id: 'settings', name: 'Settings', words: ['options', 'preferences'], on: ['pc', 'phone'] },
] as const satisfies readonly Place[];

export type PageId = (typeof PAGES)[number]['id'];
export type AppPlatformName = 'pc' | 'phone';

/** Something `/open` can open: a page, or an app's Settings tab or screen. */
export type Place = {
  id: string;
  name: string;
  /** Other names it answers to. */
  words: readonly string[];
  /** A sentence about it: a typed word or its start counts here too, below any name. */
  hint?: string;
  /** The apps that have it; absent means this app's own. */
  on?: readonly AppPlatformName[];
};

/** Lowercase words, without `&`, `·` and other marks: "Hub & sync" → hub, sync. */
export function placeWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 0);
}

/** Letters to add, drop, change or swap to turn one word into the other (Damerau–Levenshtein). */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  const at = (i: number, j: number) => rows[i]?.[j] ?? 0;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, at(i - 2, j - 2) + 1);
      }
      const row = rows[i];
      if (row) row[j] = best;
    }
  }
  return at(a.length, b.length);
}

/** Typos forgiven in a word this long: none under 4 letters, one under 8, else two. */
function allowedTypos(length: number): number {
  if (length < 4) return 0;
  return length < 8 ? 1 : 2;
}

/** 3 the same word, 2 its start, 1 with a typo or two, 0 no fit. */
function fitWord(typed: string, word: string): number {
  if (word === typed) return 3;
  if (word.startsWith(typed)) return 2;
  const typos = allowedTypos(typed.length);
  if (typos === 0) return 0;
  // A typo in the start of a longer word counts too: "scren" for "screen".
  const start = word.slice(0, typed.length);
  return Math.min(editDistance(typed, word), editDistance(typed, start)) <= typos ? 1 : 0;
}

/** How well every typed word fits the place's names; 0 when one of them fits none. */
function fitPlace(typed: readonly string[], place: Place): number {
  const words = [...placeWords(place.name), ...place.words.flatMap(placeWords)];
  const hint = placeWords(place.hint ?? '');
  let score = 0;
  for (const word of typed) {
    const named = Math.max(0, ...words.map((each) => fitWord(word, each)));
    // No typos here: a sentence has enough words for one of them to be near anything typed.
    const best = named || (hint.some((each) => each.startsWith(word)) ? 1 : 0);
    if (best === 0) return 0;
    score += best;
  }
  // A name that is all typed is better than one with more words: "settings" before "settings ai".
  return score * 10 - (placeWords(place.name).length - typed.length);
}

/** The places whose names fit the words with how well, best first; ties keep the list's order. */
export function rankPlaces<T extends Place>(
  text: string,
  places: readonly T[],
): { place: T; score: number }[] {
  const typed = placeWords(text);
  if (typed.length === 0) return [];
  return places
    .map((place, index) => ({ place, index, score: fitPlace(typed, place) }))
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ place, score }) => ({ place, score }));
}
