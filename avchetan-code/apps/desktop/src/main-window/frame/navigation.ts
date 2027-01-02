import type { IconName, LayoutId } from '@avchetan/shared';
import type { MainView } from '../../native/events';

/**
 * The menus, the same in every layout (docs/product/simpler-v0.13.0.md §1): Today · Plan ·
 * Insights · Library, then Settings; the pages of one item are tabs in the page. Search is the box
 * at the top (Ctrl+K), not a menu item.
 */
export type NavItem = { view: MainView; label: string; icon: IconName };
export type NavGroup = { id: string; label: string; icon: IconName; items: readonly NavItem[] };

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'today',
    label: 'Today',
    icon: 'home',
    // The view id stays 'timeline': the tray and the Rust window code open it by that name.
    items: [{ view: 'timeline', label: 'Today', icon: 'home' }],
  },
  {
    id: 'plan',
    label: 'Plan',
    icon: 'check',
    items: [
      { view: 'tasks', label: 'Tasks', icon: 'check' },
      { view: 'routines', label: 'Routines', icon: 'repeat' },
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    icon: 'chart',
    items: [
      { view: 'review', label: 'Review', icon: 'spark' },
      { view: 'trends', label: 'Trends', icon: 'chart' },
      { view: 'screen-time', label: 'Screen time', icon: 'monitor' },
    ],
  },
  {
    id: 'library',
    label: 'Library',
    icon: 'folder',
    items: [
      { view: 'people', label: 'People', icon: 'users' },
      { view: 'projects', label: 'Projects', icon: 'folder' },
      { view: 'tags', label: 'Tags', icon: 'tag' },
      { view: 'categories', label: 'Categories', icon: 'grid' },
    ],
  },
];

export const SETTINGS_ITEM: NavItem = { view: 'settings', label: 'Settings', icon: 'gear' };

/** Every page a menu opens, in menu order, Settings last. */
export const NAV_ITEMS: readonly NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_ITEM];

const holds = (group: NavGroup, view: MainView) => group.items.some((item) => item.view === view);

/**
 * The group a page belongs to; Search, Setup and the Setup check belong to none. *Plan my day* is
 * Plan's, though it isn't a tab.
 */
export function groupOf(view: MainView): NavGroup | undefined {
  if (view === 'plan-day') return NAV_GROUPS.find((group) => group.id === 'plan');
  return NAV_GROUPS.find((group) => holds(group, view));
}

/** What a menu item opens: the tab already open, else the one last used in it, else its first. */
export function groupTarget(group: NavGroup, view: MainView, lastTab: string | null): MainView {
  if (holds(group, view)) return view;
  const last = group.items.find((item) => item.view === lastTab);
  return (last ?? group.items[0])?.view ?? 'timeline';
}

const OTHER_TITLES: Partial<Record<MainView, string>> = {
  search: 'Search',
  setup: 'Setup',
  check: 'Setup check',
  'plan-day': 'Plan my day',
};

/** The page's name, as the top bar and the window show it. */
export function pageTitle(view: MainView): string {
  return NAV_ITEMS.find((item) => item.view === view)?.label ?? OTHER_TITLES[view] ?? '';
}

export const LAYOUT_LABELS: Record<LayoutId, string> = {
  'flat-sidebar': 'Flat sidebar',
  'grouped-sidebar': 'Grouped sidebar',
  'icon-rail': 'Icon rail',
  'top-tabs': 'Top tabs',
};
