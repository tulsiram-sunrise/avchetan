import { and, asc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from '../../schema/late-hours';
import { screenBuckets, screenDays } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import { defineSetting } from '../settings';
import { enqueueOutbox, live, type RepoDeps } from '../synced';
import { BLANK_BUCKET, deleteBuckets, deleteScreenDays } from './screen-time-forget';
import {
  localDateSchema,
  parse,
  type ScreenBucket,
  type ScreenDay,
  screenBucketId,
  screenDayId,
} from './screen-time-schema';

/**
 * Folding (ADR-0043): this device's hours of an old day become one row per app, project and name.
 *
 * What folding writes is stamped one millisecond after the time it came from, not with the clock:
 * a fold changes nothing a person did, so a deletion made on another device meanwhile must win
 * over it, whichever of the two happened first.
 */

/** The newest day folded here. An hour that turns up again for a day up to it was folded already. */
const FOLDED_UNTIL = defineSetting('screen.folded_until', z.string().nullable(), null);

const afterwards = (instant: string) => new Date(Date.parse(instant) + 1).toISOString();
const later = (a: string, b: string) => (a > b ? a : b);

type DayTotals = Omit<
  ScreenDay,
  'id' | 'createdAt' | 'updatedAt' | 'updatedByDevice' | 'deletedAt'
>;

const dayIdOf = (row: ScreenBucket | ScreenDay) =>
  screenDayId(row.deviceId, row.loggedDate, row.app, row.projectId, row.contextName);

/** One hour as part of its day's row. */
const hourAsDay = (row: ScreenBucket): DayTotals => ({
  deviceId: row.deviceId,
  loggedDate: row.loggedDate,
  app: row.app,
  appName: row.appName,
  projectId: row.projectId,
  contextName: row.contextName,
  tagPaths: row.tagPaths,
  activeSec: row.activeSec,
  eveningSec: row.hour >= LATE_FROM_HOUR ? row.activeSec : 0,
  morningSec: row.hour < NIGHT_ENDS_HOUR ? row.activeSec : 0,
  switchCount: row.switchCount,
  maxStreakSec: row.maxStreakSec,
});

const addUp = (a: DayTotals, b: DayTotals): DayTotals => ({
  ...a,
  tagPaths: [...new Set([...a.tagPaths, ...b.tagPaths])],
  activeSec: a.activeSec + b.activeSec,
  eveningSec: a.eveningSec + b.eveningSec,
  morningSec: a.morningSec + b.morningSec,
  switchCount: a.switchCount + b.switchCount,
  maxStreakSec: Math.max(a.maxStreakSec, b.maxStreakSec),
});

const totalsOf = ({
  id: _id,
  createdAt: _created,
  updatedAt: _updated,
  updatedByDevice: _by,
  deletedAt: _deleted,
  ...totals
}: ScreenDay): DayTotals => totals;

/** When each hour that belongs, or belonged, to a day's row was deleted, for those in `deletedAt`. */
function deletionsOf(
  row: Pick<ScreenDay, 'deviceId' | 'loggedDate' | 'app' | 'projectId' | 'contextName'>,
  deletedAt: ReadonlyMap<string, string>,
): string[] {
  if (deletedAt.size === 0) return [];
  return Array.from({ length: 24 }, (_, hour) =>
    // A deleted hour is blanked; only its ID still says whose it was.
    deletedAt.get(
      screenBucketId(row.deviceId, row.loggedDate, hour, row.app, row.projectId, row.contextName),
    ),
  ).filter((at) => at !== undefined);
}

/**
 * Which of a day's hours its rows don't have yet: those newer than their own row, or, without
 * one, than every row still there (an app first used after a wrong clock had the day folded, or
 * time given a project on a device that was away for months).
 */
function notYetFolded(
  hours: readonly ScreenBucket[],
  folded: readonly ScreenDay[],
  foldedBefore: boolean,
): readonly ScreenBucket[] {
  const stamps = new Map(folded.map((row) => [row.id, row.updatedAt]));
  const left = folded.filter((row) => !row.deletedAt).map((row) => row.updatedAt);
  // With no row left, the day was folded and then deleted: nothing of it is new.
  const others = left.length > 0 ? left.reduce(later) : null;
  return hours.filter((row) => {
    const foldedAt = stamps.get(dayIdOf(row)) ?? others;
    return foldedAt === null ? !foldedBefore : row.updatedAt > foldedAt;
  });
}

type DaySum = { totals: DayTotals; newest: string };

/** The hours added up per row, by the row's ID. */
function sumByRow(hours: readonly ScreenBucket[]): Map<string, DaySum> {
  const sums = new Map<string, DaySum>();
  for (const hour of hours) {
    const id = dayIdOf(hour);
    const sum = sums.get(id);
    const totals = hourAsDay(hour);
    sums.set(id, {
      totals: sum ? addUp(sum.totals, totals) : totals,
      newest: later(sum?.newest ?? '', hour.updatedAt),
    });
  }
  return sums;
}

export function screenTimeFold(deps: RepoDeps) {
  const ownDays = (db: ClientDb, day: string): Promise<ScreenDay[]> =>
    db
      .select()
      .from(screenDays)
      // Deleted ones too: they say the day was folded.
      .where(and(eq(screenDays.deviceId, deps.deviceId), eq(screenDays.loggedDate, day)));

  /**
   * Writes the day's rows from `hours`, on top of what `folded` already holds. A row is stamped
   * after the deletions of its hours known by now (time given a project from another device), so
   * `dropDeletedFolds` doesn't take them for a deletion of the row.
   */
  async function writeDayRows(
    tx: Tx,
    hours: readonly ScreenBucket[],
    folded: readonly ScreenDay[],
    deletedAt: ReadonlyMap<string, string>,
  ) {
    const known = new Map(folded.map((row) => [row.id, row]));
    const sums = sumByRow(hours);
    for (const [id, { totals, newest }] of sums) {
      const before = known.get(id);
      const values = before && !before.deletedAt ? addUp(totalsOf(before), totals) : totals;
      const updatedAt = afterwards(
        [before?.updatedAt ?? '', ...deletionsOf(totals, deletedAt)].reduce(later, newest),
      );
      const row = { ...values, updatedAt, updatedByDevice: deps.deviceId, deletedAt: null };
      if (before) await tx.update(screenDays).set(row).where(eq(screenDays.id, id));
      else await tx.insert(screenDays).values({ ...row, id, createdAt: deps.clock.now() });
      await enqueueOutbox(tx, 'screen_days', id, deps.clock.now());
    }
    return sums.size;
  }

  /** Blanked tombstones like any deleted hour's, but stamped just after the hour they replace. */
  async function retireHours(tx: Tx, hours: readonly ScreenBucket[]) {
    const now = deps.clock.now();
    for (const { id, updatedAt } of hours) {
      await tx
        .update(screenBuckets)
        .set({
          ...BLANK_BUCKET,
          deletedAt: now,
          updatedAt: afterwards(updatedAt),
          updatedByDevice: deps.deviceId,
        })
        .where(eq(screenBuckets.id, id));
      await enqueueOutbox(tx, 'screen_buckets', id, now);
    }
  }

  return {
    /** This device's days before `before` that still have hours, oldest first. */
    async daysToFold(db: ClientDb, before: string, limit: number): Promise<string[]> {
      const rows = await db
        .selectDistinct({ day: screenBuckets.loggedDate })
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            eq(screenBuckets.deviceId, deps.deviceId),
            lt(screenBuckets.loggedDate, before),
          ),
        )
        .orderBy(asc(screenBuckets.loggedDate))
        .limit(limit);
      return rows.map((row) => row.day);
    },

    /**
     * Folds one of this device's days. A day is folded once: hours that turn up again (an old
     * backup restored on the hub) are deleted, never added again. Only hours newer than the
     * day's rows are added to them: recorded since, when a wrong clock had the day folded early.
     */
    async foldDay(tx: Tx, day: string): Promise<{ hours: number; rows: number }> {
      parse(localDateSchema, day);
      const all = await tx
        .select()
        .from(screenBuckets)
        .where(and(eq(screenBuckets.deviceId, deps.deviceId), eq(screenBuckets.loggedDate, day)))
        .orderBy(asc(screenBuckets.hour));
      const hours = all.filter((row) => !row.deletedAt);
      const deletedAt = new Map(
        all.filter((row) => row.deletedAt).map((row) => [row.id, row.updatedAt]),
      );
      const folded = await ownDays(tx, day);
      const until = (await FOLDED_UNTIL.load(tx)) ?? '';

      const fresh = notYetFolded(hours, folded, day <= until);
      const again = hours.filter((row) => !fresh.includes(row)).map((row) => row.id);
      await deleteBuckets(tx, deps, again);
      const rows = await writeDayRows(tx, fresh, folded, deletedAt);
      await retireHours(tx, fresh);
      if (day > until) await FOLDED_UNTIL.save(tx, day, deps.clock.now());
      return { hours: hours.length, rows };
    },

    /**
     * With each pulled page: deletes this device's day rows whose hours another device deleted
     * before it knew of the fold. In the pull itself, as an old deletion may be purged right
     * after it. Deleting always takes a whole day or a whole app, so one such hour is enough;
     * hours deleted before the fold are older than the row's stamp.
     */
    async dropDeletedFolds(tx: Tx, pulled: readonly ScreenBucket[]): Promise<number> {
      const deleted = pulled.filter(
        (row) =>
          row.deletedAt && row.deviceId === deps.deviceId && row.updatedByDevice !== deps.deviceId,
      );
      const deletedAt = new Map(deleted.map((row) => [row.id, row.updatedAt]));
      const drop: string[] = [];
      for (const day of new Set(deleted.map((row) => row.loggedDate))) {
        for (const row of await ownDays(tx, day)) {
          if (row.deletedAt) continue;
          if (deletionsOf(row, deletedAt).some((at) => at > row.updatedAt)) drop.push(row.id);
        }
      }
      return (await deleteScreenDays(tx, deps, drop)).length;
    },
  };
}
