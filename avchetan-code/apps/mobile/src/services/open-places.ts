import { PAGES, type PageId, type Place, rankPlaces } from '@avchetan/core';
import { type Href, router } from 'expo-router';
import { MENU, PAGE_HREFS } from '../navigation/menu';
import { usePlanWords } from '../stores/plan-page';
import { useSearchState } from '../stores/search';

/**
 * What `/open` can open on the phone (docs/product/new-look.md §3): the shared pages and every
 * settings screen of the More tab's list, as `settings:<screen>`.
 */

const SETTINGS_SCREENS: readonly (Place & { href: Href })[] = MENU.flatMap(({ items }) =>
  items.flatMap((item) => {
    if (!('href' in item) || !item.id.startsWith('settings:')) return [];
    // More says "Screen time settings" beside the page; after "Settings ·" it's said once.
    const name = `Settings · ${item.title.replace(/ settings$/, '')}`;
    return [{ id: item.id, name, words: item.words, href: item.href }];
  }),
);

export const PHONE_PLACES: readonly Place[] = [...PAGES, ...SETTINGS_SCREENS];

/** A page's name here. A taught command may hold a PC Settings page, matched as `/open` does. */
export function pageName(id: string): string {
  const place =
    PHONE_PLACES.find((each) => each.id === id) ?? rankPlaces(id, PHONE_PLACES)[0]?.place;
  return place?.name ?? id.replace('settings:', 'Settings · ');
}

/** Set when a command opens a page, so a capture opened from the widget stays in the app. */
let openedPage = false;

/** Whether the capture box was left for a page (reads it once). */
export function takeOpenedPage(): boolean {
  const opened = openedPage;
  openedPage = false;
  return opened;
}

/** Leaves the capture box for the place; `text` is the words for Search. */
export async function openPlace(id: string, text: string): Promise<void> {
  const href =
    SETTINGS_SCREENS.find((screen) => screen.id === id)?.href ?? PAGE_HREFS[id as PageId];
  if (!href) return;
  if (id === 'search') useSearchState.getState().setText(text);
  leaveFor(href);
}

/** `/plan`: *Plan my day*, which has the AI read the words. */
export async function openPlanDay(words: string): Promise<void> {
  usePlanWords.setState({ words });
  leaveFor('/plan-day');
}

function leaveFor(href: Href) {
  openedPage = true;
  if (router.canGoBack()) router.back();
  router.navigate(href);
}
