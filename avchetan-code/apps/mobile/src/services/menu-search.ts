import { type Place, placeWords, rankPlaces } from '@avchetan/core';
import { MENU, type MenuItem } from '../navigation/menu';

/** An item of the More tab that fits what was typed, with the settings inside it that do. */
export type MenuResult = { item: MenuItem; settings: string[] };

type Entry = { item: MenuItem; place: Place; settings: Place[] };

const ENTRIES: readonly Entry[] = MENU.flatMap((group) =>
  group.items.map((item) => ({
    item,
    place: { id: item.id, name: item.title, words: [...item.words, group.title], hint: item.hint },
    settings: item.settings.map(({ name, words }) => ({ id: name, name, words })),
  })),
);

/**
 * The settings of one page that fit. A word may also be the page's (*brief reminder*), but one of
 * them has to be the setting's own, or typing a page's name would list everything on it.
 */
function fittingSettings(typed: string, entry: Entry): { name: string; score: number }[] {
  const { place, settings } = entry;
  const own = settings.filter((each) =>
    placeWords(typed).some((word) => rankPlaces(word, [each]).length > 0),
  );
  const withPage = own.map((each) => ({
    ...each,
    words: [...each.words, place.name, ...place.words],
  }));
  return rankPlaces(typed, withPage).map((fit) => ({ name: fit.place.name, score: fit.score }));
}

/**
 * What the More tab's search box finds (docs/product/more-search.md): pages by name, other words
 * and hint, and the settings inside them, matched as `/open` matches. Best first; an item shows
 * once, with its settings that fit.
 */
export function searchMenu(typed: string): MenuResult[] {
  return ENTRIES.map((entry) => {
    const settings = fittingSettings(typed, entry);
    const own = rankPlaces(typed, [entry.place])[0]?.score ?? 0;
    const score = Math.max(own, settings[0]?.score ?? 0);
    return { item: entry.item, settings: settings.map(({ name }) => name), score };
  })
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item, settings }) => ({ item, settings }));
}
