import type { IconName, LayoutId } from '@avchetan/shared';

/**
 * The phone's four tab bars, one for each layout (docs/product/new-look.md §1): which tabs show,
 * in order. Every tab is a screen in app/(tabs)/; the ones a bar leaves out are hidden.
 */

export type TabName =
  | 'index'
  | 'tasks'
  | 'plan'
  | 'write'
  | 'insights'
  | 'find'
  | 'ask'
  | 'people-list'
  | 'more';

export const TAB_NAMES: readonly TabName[] = [
  'index',
  'tasks',
  'plan',
  'write',
  'insights',
  'find',
  'ask',
  'people-list',
  'more',
];

export type TabBar = {
  tabs: readonly TabName[];
  /** What the last tab, the list of every other page and setting, is called in this bar. */
  moreTitle: string;
  /** Drawn as a rounded bar above the bottom edge (Journal's and Bento's). */
  floating: boolean;
};

export const TAB_BARS: Record<LayoutId, TabBar> = {
  'flat-sidebar': { tabs: ['index', 'tasks', 'ask', 'more'], moreTitle: 'More', floating: false },
  'grouped-sidebar': {
    tabs: ['index', 'plan', 'write', 'insights', 'more'],
    moreTitle: 'More',
    floating: false,
  },
  'icon-rail': {
    tabs: ['index', 'tasks', 'find', 'ask', 'more'],
    moreTitle: 'All',
    floating: false,
  },
  'top-tabs': {
    tabs: ['index', 'plan', 'write', 'people-list', 'more'],
    moreTitle: 'Library',
    floating: true,
  },
};

/** What each layout is called in Settings → Appearance on the phone. */
export const TAB_BAR_LABELS: Record<LayoutId, string> = {
  'flat-sidebar': 'Simple tabs (Today · Tasks · Ask · More)',
  'grouped-sidebar': 'Grouped tabs (Today · Plan · ✎ · Insights · More)',
  'icon-rail': 'Quick tabs (Today · Tasks · Find · Ask · All)',
  'top-tabs': 'Floating tabs (Today · Plan · ✎ · People · Library)',
};

export const TAB_TITLES: Record<Exclude<TabName, 'more'>, string> = {
  index: 'Today',
  tasks: 'Tasks',
  plan: 'Plan',
  write: 'Write',
  insights: 'Insights',
  find: 'Find',
  ask: 'Ask',
  'people-list': 'People',
};

export const TAB_ICONS: Record<TabName, IconName> = {
  index: 'home',
  tasks: 'check',
  plan: 'check',
  write: 'pen',
  insights: 'chart',
  find: 'search',
  ask: 'ask',
  'people-list': 'users',
  more: 'more',
};
