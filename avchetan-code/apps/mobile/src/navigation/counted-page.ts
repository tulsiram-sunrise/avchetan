import type { UsagePage } from '@avchetan/core';

const COUNTED: Readonly<Record<string, UsagePage>> = {
  '/': 'today',
  '/tasks': 'tasks',
  '/routines': 'routines',
  '/plan-day': 'plan-day',
  '/people': 'people',
  '/people-list': 'people',
  '/trends': 'trends',
  '/screen-time': 'screen-time',
  '/projects': 'projects',
  '/tags': 'tags',
  '/search': 'search',
  '/find': 'search',
  '/ask': 'ask',
};

/**
 * What a screen counts as in *What you use*. Null for the rest: one entry, person or project, the
 * capture sheet, the More list, and the Plan and Insights tabs, whose pages count themselves.
 */
export function countedPage(pathname: string): UsagePage | null {
  if (pathname.startsWith('/settings/')) return 'settings';
  return COUNTED[pathname] ?? null;
}
