import { PAGES, rankPlaces } from '@avchetan/core';
import type { MainView } from '../../native/events';
import { SETTINGS_TABS, type SettingsTab } from '../../services/settings-tabs';
import { NAV_ITEMS } from './navigation';

/** One line of the palette: a page, a Settings tab, or searching your entries for the words. */
export type PaletteItem =
  | { kind: 'page'; id: string; label: string; view: MainView }
  | { kind: 'settings'; id: string; label: string; tab: SettingsTab }
  | { kind: 'search'; id: string; label: string; text: string };

/** A page's other names from the shared list (`/open`'s): Today answers to "days" too. */
function wordsFor(view: MainView): readonly string[] {
  const id = view === 'timeline' ? 'today' : view;
  return PAGES.find((page) => page.id === id)?.words ?? [];
}

const PLACES: readonly (PaletteItem & { name: string; words: readonly string[] })[] = [
  ...NAV_ITEMS.map((item) => ({
    kind: 'page' as const,
    id: item.view,
    label: item.label,
    view: item.view,
    name: item.label,
    words: wordsFor(item.view),
  })),
  ...SETTINGS_TABS.map((tab) => ({
    kind: 'settings' as const,
    id: `settings-${tab.id}`,
    label: `Settings · ${tab.label}`,
    tab: tab.id,
    name: `Settings · ${tab.label}`,
    words: [tab.id],
  })),
];

/**
 * The pages and Settings tabs whose names fit what was typed, best first and forgiving typos,
 * as `/open` does (new-look.md §3), then a line that searches your entries for it.
 */
export function paletteItems(typed: string): PaletteItem[] {
  const words = typed.trim();
  if (!words) return [...PLACES];
  return [
    ...rankPlaces(words, PLACES).map(({ place }) => place),
    { kind: 'search', id: 'search', label: `Search for “${words}”`, text: words },
  ];
}
