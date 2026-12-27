import { type ClientStore, defineSetting, type ScreenBucket } from '@avchetan/db/sqlite';
import { localDateSchema } from '@avchetan/shared';
import { z } from 'zod';
import type { ScreenAppTime, ScreenNameTime } from './day';
import { appKey } from './sessions';
import { SITE_TIME_SETTING } from './site-time';

/**
 * Suggestions for browser time (docs/product/screen-time-goals.md §3): linking a whole browser to
 * one project is rarely right, so it offers a word of the tab titles instead, a listed work site's
 * name when enough of the time was on one.
 */

/** Less than this on a site doesn't name it. */
export const SITE_FROM_SEC = 30 * 60;

const hourSchema = z.object({ loggedDate: localDateSchema, hour: z.int().min(0).max(23) });

/**
 * The hour a word was last linked from a suggestion. Earlier hours can't be moved, so they stop
 * counting toward the next one: it doesn't ask again right after an answer.
 */
export const BROWSER_LINKED_SETTING = defineSetting(
  'screen.browser_linked',
  hourSchema.nullable(),
  null,
);

type Hour = z.infer<typeof hourSchema>;
const hourKey = ({ loggedDate, hour }: Hour) => `${loggedDate}|${String(hour).padStart(2, '0')}`;

export type BrowserTime = ScreenAppTime & { site: ScreenNameTime | null };

/**
 * Each browser's time with no project since the last linked word. `buckets` are the PC browsers'
 * without a project; `isKnown` says a site is already some project's word. Site time counts only
 * for hours still there, so nothing deleted or moved to a project is named.
 */
export async function browserTime(
  store: ClientStore,
  buckets: readonly ScreenBucket[],
  isKnown: (site: string) => boolean,
): Promise<BrowserTime[]> {
  if (buckets.length === 0) return [];
  const [rows, linked] = await Promise.all([
    SITE_TIME_SETTING.load(store.db),
    BROWSER_LINKED_SETTING.load(store.db),
  ]);
  const after = linked ? hourKey(linked) : '';
  const browsers = new Map<string, ScreenAppTime & { hours: Set<string> }>();
  for (const bucket of buckets) {
    if (hourKey(bucket) <= after) continue;
    const { app, appName } = bucket;
    const browser = browsers.get(appKey(app)) ?? { app, appName, activeSec: 0, hours: new Set() };
    browser.activeSec += bucket.activeSec;
    browser.hours.add(hourKey(bucket));
    browsers.set(appKey(app), browser);
  }
  return [...browsers].map(([key, { hours, ...browser }]) => {
    const sites = new Map<string, number>();
    for (const row of rows) {
      if (row.app !== key || !hours.has(hourKey(row)) || isKnown(row.site)) continue;
      sites.set(row.site, (sites.get(row.site) ?? 0) + row.activeSec);
    }
    const [most] = [...sites].sort((a, b) => b[1] - a[1]);
    const named = most && most[1] >= SITE_FROM_SEC;
    return { ...browser, site: named ? { name: most[0], activeSec: most[1] } : null };
  });
}
