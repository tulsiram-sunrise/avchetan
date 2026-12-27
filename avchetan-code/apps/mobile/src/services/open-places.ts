import { PAGES, type PageId, type Place } from '@avchetan/core';
import { type Href, router } from 'expo-router';
import { useSearchState } from '../stores/search';

/**
 * What `/open` can open on the phone (docs/product/new-look.md §3): the shared pages and every
 * screen under More → Settings, as `settings:<screen>`.
 */

const SETTINGS_SCREENS: readonly (Place & { href: Href })[] = [
  ['appearance', 'Appearance', ['theme', 'tabs', 'dark']],
  ['reminders', 'Reminders', ['notifications']],
  ['ai-models', 'AI models', ['ai', 'models']],
  ['voice', 'Voice', []],
  ['brief', 'Daily brief', []],
  ['screen-time', 'Screen time', ['usage', 'ignored']],
  ['learned', 'What Avchetan learned', []],
  ['app-lock', 'App lock', ['lock']],
  ['private-tags', 'Private tags', ['private']],
  ['sync', 'Sync', ['hub', 'server']],
  ['data', 'Your data', ['export', 'backup']],
  ['check', 'Setup check', []],
  ['time-zone', 'Time zone', []],
  ['about', 'About', ['version', 'update']],
].map(([id, label, words]) => ({
  id: `settings:${id}`,
  name: `Settings · ${label}`,
  words: words as string[],
  href: `/settings/${id}` as Href,
}));

const PAGE_HREFS: Record<PageId, Href | null> = {
  today: '/',
  tasks: '/tasks',
  routines: '/routines',
  people: '/people',
  review: null,
  trends: '/trends',
  'screen-time': '/screen-time',
  projects: '/projects',
  tags: '/tags',
  categories: null,
  search: '/search',
  // Settings on the phone are the More tab's list.
  settings: '/more',
};

export const PHONE_PLACES: readonly Place[] = [...PAGES, ...SETTINGS_SCREENS];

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
  openedPage = true;
  if (router.canGoBack()) router.back();
  router.navigate(href);
}
