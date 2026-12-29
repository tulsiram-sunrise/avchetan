import { type ClientStore, defineSetting, isHourRow, type Tx } from '@avchetan/db/sqlite';
import { addDays, type LocalDate, localDateSchema, type TimeZone } from '@avchetan/shared';
import { z } from 'zod';
import { splitIntoHours } from './hours';
import { appKey, type PreparedSession } from './sessions';

/**
 * Minutes a browser spent on a listed work site without a project (screen-time-goals.md §3), for
 * suggesting a word. Kept on this PC only, for 7 days: a device setting, so it never syncs, isn't
 * in the export, and no model sees it.
 */

const siteTimeSchema = z.object({
  loggedDate: localDateSchema,
  hour: z.int().min(0).max(23),
  /** The browser's file name, in lower case. */
  app: z.string().min(1),
  site: z.string().min(1),
  activeSec: z.int().nonnegative(),
});
export type SiteTime = z.infer<typeof siteTimeSchema>;

export const SITE_TIME_SETTING = defineSetting('screen.site_time', z.array(siteTimeSchema), []);

/** The first of the days whose site time is kept. */
const KEPT_DAYS = 7;
const firstKept = (today: LocalDate) => addDays(today, 1 - KEPT_DAYS);

const keyOf = (row: SiteTime) => `${row.loggedDate}|${row.hour}|${row.app}|${row.site}`;

/** The time of sessions that name a site and got no project, by hour. */
export function siteTimeFrom(sessions: readonly PreparedSession[], timeZone: TimeZone): SiteTime[] {
  return sessions.flatMap(({ site, projectId, app, startMs, endMs }) =>
    site && projectId === null
      ? splitIntoHours(startMs, endMs, timeZone).map((piece) => ({
          loggedDate: piece.date,
          hour: piece.hour,
          app: appKey(app),
          site,
          activeSec: Math.round((piece.endMs - piece.startMs) / 1000),
        }))
      : [],
  );
}

/** Adds up what is new, in the transaction that writes the hours. */
export async function addSiteTime(
  store: ClientStore,
  tx: Tx,
  added: readonly SiteTime[],
): Promise<void> {
  if (added.length === 0) return;
  const rows = new Map((await SITE_TIME_SETTING.load(tx)).map((row) => [keyOf(row), row]));
  for (const row of added) {
    const activeSec = (rows.get(keyOf(row))?.activeSec ?? 0) + row.activeSec;
    rows.set(keyOf(row), { ...row, activeSec });
  }
  await SITE_TIME_SETTING.save(tx, [...rows.values()], store.clock.now());
}

/** Deletes the site time `drop` is true for, with the screen time it belongs to. */
export async function dropSiteTime(
  store: ClientStore,
  tx: Tx,
  drop: (row: SiteTime) => boolean,
): Promise<void> {
  const rows = await SITE_TIME_SETTING.load(tx);
  const kept = rows.filter((row) => !drop(row));
  if (kept.length < rows.length) await SITE_TIME_SETTING.save(tx, kept, store.clock.now());
}

/**
 * At start and each midnight: what is older than 7 days goes, and what belongs to hours deleted
 * on another device.
 */
export async function tidySiteTime(store: ClientStore, today: LocalDate): Promise<void> {
  if ((await SITE_TIME_SETTING.load(store.db)).length === 0) return;
  await store.write(async (tx) => {
    const from = firstKept(today);
    const buckets = await store.repos.screenTime.listBuckets(tx, from, addDays(today, 1));
    const hourOf = (row: { loggedDate: string; hour: number; app: string }) =>
      `${row.loggedDate}|${row.hour}|${appKey(row.app)}`;
    const recorded = new Set(buckets.filter(isHourRow).map(hourOf));
    await dropSiteTime(store, tx, (row) => row.loggedDate < from || !recorded.has(hourOf(row)));
  });
}
