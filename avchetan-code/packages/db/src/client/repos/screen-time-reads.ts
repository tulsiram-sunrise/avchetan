import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { focusBlocks, screenBuckets, screenIgnoredApps } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { getById, live } from '../synced';
import {
  appKey,
  type FocusBlock,
  parse,
  type ScreenBucket,
  type ScreenIgnoredApp,
  screenIgnoredAppId,
  type UnassignedRange,
  unassignedRangeSchema,
} from './screen-time-schema';

/** Screen time's reads: buckets, totals, focus blocks, unassigned time, ignored apps. */

/**
 * Every device's time in `app` with no project, from `from` to `to`, in hours before
 * `before` (the current hour, which the PC is still adding to, never counts).
 */
export async function findUnassigned(
  db: ClientDb,
  range: UnassignedRange,
): Promise<ScreenBucket[]> {
  const { app, contextName, from, to, before } = parse(unassignedRangeSchema, range);
  const rows = await db
    .select()
    .from(screenBuckets)
    .where(
      and(
        live(screenBuckets),
        isNull(screenBuckets.projectId),
        sql`lower(${screenBuckets.app}) = ${appKey(app)}`,
        contextName
          ? sql`lower(${screenBuckets.contextName}) = ${contextName.toLowerCase()}`
          : undefined,
        gte(screenBuckets.loggedDate, from),
        lte(screenBuckets.loggedDate, to),
      ),
    )
    .orderBy(asc(screenBuckets.loggedDate), asc(screenBuckets.hour));
  return rows.filter(
    (row) =>
      row.loggedDate < before.loggedDate ||
      (row.loggedDate === before.loggedDate && row.hour < before.hour),
  );
}

export function screenTimeReads() {
  return {
    /** Every device's buckets from `from` to `to` (local dates, both included). */
    listBuckets(db: ClientDb, from: string, to: string): Promise<ScreenBucket[]> {
      return db
        .select()
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, from),
            lte(screenBuckets.loggedDate, to),
          ),
        )
        .orderBy(asc(screenBuckets.loggedDate), asc(screenBuckets.hour), asc(screenBuckets.app));
    },

    /**
     * Every device's seconds per day from `from` to `to`, with the seconds in hours from
     * `eveningFrom` and before `morningUntil` apart, for late time (trends and patterns).
     */
    async dailyTotals(
      db: ClientDb,
      range: { from: string; to: string; eveningFrom: number; morningUntil: number },
    ): Promise<
      { loggedDate: string; activeSec: number; eveningSec: number; morningSec: number }[]
    > {
      const rows = await db
        .select({
          loggedDate: screenBuckets.loggedDate,
          activeSec: sql<number>`sum(${screenBuckets.activeSec})`,
          eveningSec: sql<number>`sum(case when ${screenBuckets.hour} >= ${range.eveningFrom} then ${screenBuckets.activeSec} else 0 end)`,
          morningSec: sql<number>`sum(case when ${screenBuckets.hour} < ${range.morningUntil} then ${screenBuckets.activeSec} else 0 end)`,
        })
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, range.from),
            lte(screenBuckets.loggedDate, range.to),
          ),
        )
        .groupBy(screenBuckets.loggedDate)
        .orderBy(asc(screenBuckets.loggedDate));
      return rows.map((row) => ({
        loggedDate: row.loggedDate,
        activeSec: Number(row.activeSec),
        eveningSec: Number(row.eveningSec),
        morningSec: Number(row.morningSec),
      }));
    },

    /** Every device's seconds on a project, in all and from `since` (a local date) on. */
    async projectSeconds(
      db: ClientDb,
      projectId: string,
      since: string,
    ): Promise<{ allSec: number; sinceSec: number }> {
      const row = await db
        .select({
          allSec: sql<number>`coalesce(sum(${screenBuckets.activeSec}), 0)`,
          sinceSec: sql<number>`coalesce(sum(case when ${screenBuckets.loggedDate} >= ${since} then ${screenBuckets.activeSec} else 0 end), 0)`,
        })
        .from(screenBuckets)
        .where(and(live(screenBuckets), eq(screenBuckets.projectId, projectId)))
        .get();
      return { allSec: Number(row?.allSec ?? 0), sinceSec: Number(row?.sinceSec ?? 0) };
    },

    /** Every device's focus blocks that started from `from` to `to`, oldest first. */
    listFocusBlocks(db: ClientDb, from: string, to: string): Promise<FocusBlock[]> {
      return db
        .select()
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            gte(focusBlocks.loggedDate, from),
            lte(focusBlocks.loggedDate, to),
          ),
        )
        .orderBy(asc(focusBlocks.startedAt));
    },

    /** A focus block by ID, deleted or not. */
    focusBlockById: (db: ClientDb, id: string) => getById(db, focusBlocks, id),

    /** Unassigned time in an app, for the *last 7 days* offer. */
    unassigned: findUnassigned,

    /** The synced list of apps screen time doesn't record, by name. */
    listIgnoredApps(db: ClientDb): Promise<ScreenIgnoredApp[]> {
      return db
        .select()
        .from(screenIgnoredApps)
        .where(live(screenIgnoredApps))
        .orderBy(asc(screenIgnoredApps.appName));
    },

    /** Whether `app` is on the ignore list (case ignored). */
    async isIgnored(db: ClientDb, app: string): Promise<boolean> {
      const row = await db
        .select({ id: screenIgnoredApps.id })
        .from(screenIgnoredApps)
        .where(and(eq(screenIgnoredApps.id, screenIgnoredAppId(app)), live(screenIgnoredApps)))
        .get();
      return row !== undefined;
    },
  };
}
