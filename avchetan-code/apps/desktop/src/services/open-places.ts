import { PAGES, type PageId, type Place } from '@avchetan/core';
import type { MainView } from '../native/events';
import { SETTINGS_TABS, type SettingsTab } from './settings-tabs';

/**
 * What `/open` can open on the PC (docs/product/new-look.md §3): the shared pages and every
 * Settings tab, as `settings:<tab>`.
 */

/** Other words for a tab, as `/settings` already takes them. */
export const TAB_ALIASES: Record<string, SettingsTab> = {
  lock: 'privacy',
  sync: 'hub',
  shortcut: 'capture',
  commands: 'capture',
  taught: 'capture',
  models: 'ai',
};

const TAB_PREFIX = 'settings:';

export const PC_PLACES: readonly Place[] = [
  ...PAGES,
  ...SETTINGS_TABS.map((tab) => ({
    id: `${TAB_PREFIX}${tab.id}`,
    name: `Settings · ${tab.label}`,
    words: [
      tab.id,
      ...Object.entries(TAB_ALIASES)
        .filter(([, id]) => id === tab.id)
        .map(([word]) => word),
    ],
  })),
];

/** Where a place is: a page of the main window, or a Settings tab. */
export function placeTarget(
  id: string,
): { view: MainView } | { tab: SettingsTab | null } | { search: true } {
  if (id.startsWith(TAB_PREFIX)) return { tab: id.slice(TAB_PREFIX.length) as SettingsTab };
  const page = id as PageId;
  if (page === 'settings') return { tab: null };
  if (page === 'search') return { search: true };
  // The view id stays 'timeline' (navigation.ts).
  return { view: page === 'today' ? 'timeline' : page };
}
