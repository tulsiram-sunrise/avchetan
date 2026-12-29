import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from '../../schema/late-hours';
import {
  focusBlocks,
  screenBuckets,
  screenDays,
  screenIgnoredApps,
} from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { getById, live } from '../synced';
import {
  appKey,
  type FocusBlock,
  parse,
  type ScreenBucket,
  type ScreenIgnoredApp,
  type ScreenTimeRow,
  screenIgnoredAppId,
  type UnassignedRange,
  unassignedRangeSchema,
} from './screen-time-schema';

/** Screen time's reads: buckets, totals, focus blocks, unassigned time, ignored apps. */

export type ScreenDayTotals = {
  loggedDate: string;
  activeSec: number;
  eveningSec: number;
  morningSec: number;
};

const inDates = (table: typeof screenBuckets | typeof screenDays, from: string, to: string) =>
  and(live(table), gte(table.loggedDate, from), lte(table.loggedDate, to));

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
    /**
     * Every device's time from `from` to `to` (local dates, both included): hours, and one row per
     * app for days already folded (ADR-0043), whose `hour` is null.
     */
    async listBuckets(db: ClientDb, from: string, to: string): Promise<ScreenTimeRow[]> {
      const hours = await db
        .select()
        .from(screenBuckets)
        .where(inDates(screenBuckets, from, to))
        .orderBy(asc(screenBuckets.loggedDate), asc(screenBuckets.hour), asc(screenBuckets.app));
      const days = await db
        .select()
        .from(screenDays)
        .where(inDates(screenDays, from, to))
        .orderBy(asc(screenDays.loggedDate), asc(screenDays.app));
      return [...days.map((day) => ({ ...day, hour: null })), ...hours];
    },

    /**
     * Every device's seconds per day from `from` to `to`, with the seconds from 23:00 and before
     * 04:00 apart, for late time (trends and patterns).
     */
    async dailyTotals(
      db: ClientDb,
      { from, to }: { from: string; to: string },
    ): Promise<ScreenDayTotals[]> {
      const { hour, activeSec } = screenBuckets;
      const hours = await db
        .select({
          loggedDate: screenBuckets.loggedDate,
          activeSec: sql<number>`sum(${activeSec})`,
          eveningSec: sql<number>`sum(case when ${hour} >= ${LATE_FROM_HOUR} then ${activeSec} else 0 end)`,
          morningSec: sql<number>`sum(case when ${hour} < ${NIGHT_ENDS_HOUR} then ${activeSec} else 0 end)`,
        })
        .from(screenBuckets)
        .where(inDates(screenBuckets, from, to))
        .groupBy(screenBuckets.loggedDate);
      const days = await db
        .select({
          loggedDate: screenDays.loggedDate,
          activeSec: sql<number>`sum(${screenDays.activeSec})`,
          eveningSec: sql<number>`sum(${screenDays.eveningSec})`,
          morningSec: sql<number>`sum(${screenDays.morningSec})`,
        })
        .from(screenDays)
        .where(inDates(screenDays, from, to))
        .groupBy(screenDays.loggedDate);
      // One device may have folded a day another one still has in hours.
      const totals = new Map<string, ScreenDayTotals>();
      for (const row of [...hours, ...days]) {
        const sum = totals.get(row.loggedDate);
        totals.set(row.loggedDate, {
          loggedDate: row.loggedDate,
          activeSec: (sum?.activeSec ?? 0) + Number(row.activeSec),
          eveningSec: (sum?.eveningSec ?? 0) + Number(row.eveningSec),
          morningSec: (sum?.morningSec ?? 0) + Number(row.morningSec),
        });
      }
      return [...totals.values()].sort((a, b) => (a.loggedDate < b.loggedDate ? -1 : 1));
    },

    /** Every device's seconds on a project, in all and from `since` (a local date) on. */
    async projectSeconds(
      db: ClientDb,
      projectId: string,
      since: string,
    ): Promise<{ allSec: number; sinceSec: number }> {
      let allSec = 0;
      let sinceSec = 0;
      for (const table of [screenBuckets, screenDays]) {
        const row = await db
          .select({
            allSec: sql<number>`coalesce(sum(${table.activeSec}), 0)`,
            sinceSec: sql<number>`coalesce(sum(case when ${table.loggedDate} >= ${since} then ${table.activeSec} else 0 end), 0)`,
          })
          .from(table)
          .where(and(live(table), eq(table.projectId, projectId)))
          .get();
        allSec += Number(row?.allSec ?? 0);
        sinceSec += Number(row?.sinceSec ?? 0);
      }
      return { allSec, sinceSec };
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
