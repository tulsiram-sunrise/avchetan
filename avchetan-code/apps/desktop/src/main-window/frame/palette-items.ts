import type { MainView } from '../../native/events';
import { SETTINGS_TABS, type SettingsTab } from '../../services/settings-tabs';
import { NAV_ITEMS } from './navigation';

/** One line of the palette: a page, a Settings tab, or searching your entries for the words. */
export type PaletteItem =
  | { kind: 'page'; id: string; label: string; view: MainView }
  | { kind: 'settings'; id: string; label: string; tab: SettingsTab }
  | { kind: 'search'; id: string; label: string; text: string };

const PLACES: readonly PaletteItem[] = [
  ...NAV_ITEMS.map(
    (item): PaletteItem => ({ kind: 'page', id: item.view, label: item.label, view: item.view }),
  ),
  ...SETTINGS_TABS.map(
    (tab): PaletteItem => ({
      kind: 'settings',
      id: `settings-${tab.id}`,
      label: `Settings · ${tab.label}`,
      tab: tab.id,
    }),
  ),
];

/** How well the words fit a name: 2 the name starts with them, 1 a word in it does, 0 not. */
function fit(label: string, words: string): number {
  const name = label.toLowerCase();
  if (name.startsWith(words)) return 2;
  return name.split(/[\s·]+/).some((word) => word.startsWith(words)) || name.includes(words)
    ? 1
    : 0;
}

/**
 * The pages and Settings tabs whose names fit what was typed, best first, then a line that
 * searches your entries for it. Typo-tolerant matching comes with `/open` (new-look.md §3).
 */
export function paletteItems(typed: string): PaletteItem[] {
  const words = typed.trim().toLowerCase();
  if (!words) return [...PLACES];
  const places = PLACES.map((item) => ({ item, score: fit(item.label, words) }))
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((each) => each.item);
  return [
    ...places,
    { kind: 'search', id: 'search', label: `Search for “${typed.trim()}”`, text: typed.trim() },
  ];
}
