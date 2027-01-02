import { addDays, type LocalDate, startOfDay, type TimeZone } from '@avchetan/shared';
import { and, count, eq, gte, lt, type SQL, sql, sum } from 'drizzle-orm';
import type { RawLogSource } from '../schema/enums';
import {
  askHistory,
  dayPlans,
  rawLogs,
  recipes,
  routineDays,
  screenGoals,
  usageCounts,
} from '../schema/sqlite/tables';
import type { ClientDb, Tx } from './database';
import { live, type SyncedTable } from './synced';

/**
 * What *What you use* counts on this device (docs/product/simpler-v0.13.0.md §9): a small daily
 * counter, and rows that exist anyway. Nothing here is synced, so nothing joins the outbox.
 */

/** Adds one to the day's count, and drops the days before `keepFrom`. */
export async function addUsage(
  tx: Tx,
  entry: { day: LocalDate; name: string; keepFrom: LocalDate },
): Promise<void> {
  const { day, name, keepFrom } = entry;
  await tx
    .insert(usageCounts)
    .values({ day, name, count: 1 })
    .onConflictDoUpdate({
      target: [usageCounts.day, usageCounts.name],
      set: { count: sql`${usageCounts.count} + 1` },
    });
  await tx.delete(usageCounts).where(lt(usageCounts.day, keepFrom));
}

export async function clearUsage(tx: Tx): Promise<void> {
  await tx.delete(usageCounts);
}

/** Each name's total from `from` on. */
export async function usageSince(db: ClientDb, from: LocalDate): Promise<Map<string, number>> {
  const rows = await db
    .select({ name: usageCounts.name, total: sum(usageCounts.count).mapWith(Number) })
    .from(usageCounts)
    .where(gte(usageCounts.day, from))
    .groupBy(usageCounts.name);
  return new Map(rows.map(({ name, total }) => [name, total]));
}

/** What the rows of the last days say was done on this device. */
export type RowUsage = {
  entries: Partial<Record<RawLogSource, number>>;
  questions: number;
  plans: number;
  routinesTicked: number;
  /** As they are now, whichever device set them. */
  goals: number;
  commands: number;
  shortcuts: number;
};

/**
 * Counts rows from `from` to `to`, both included. A plan or a tick keeps only the device that
 * changed it last, so one changed on two devices counts there.
 */
export async function rowUsage(
  db: ClientDb,
  options: { deviceId: string; from: LocalDate; to: LocalDate; timeZone: TimeZone },
): Promise<RowUsage> {
  const { deviceId, from, to, timeZone } = options;
  const start = startOfDay(from, timeZone);
  const end = startOfDay(addDays(to, 1), timeZone);
  const countOf = async (table: SyncedTable, where: SQL | undefined) =>
    (
      await db
        .select({ n: count() })
        .from(table)
        .where(and(live(table), where))
        .get()
    )?.n ?? 0;

  const sources = await db
    .select({ source: rawLogs.source, n: count() })
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.originDeviceId, deviceId),
        gte(rawLogs.capturedAt, start),
        lt(rawLogs.capturedAt, end),
      ),
    )
    .groupBy(rawLogs.source);
  const questions = await db
    .select({ n: count() })
    .from(askHistory)
    .where(and(gte(askHistory.createdAt, start), lt(askHistory.createdAt, end)))
    .get();
  return {
    entries: Object.fromEntries(sources.map(({ source, n }) => [source, n])),
    questions: questions?.n ?? 0,
    plans: await countOf(
      dayPlans,
      and(
        eq(dayPlans.updatedByDevice, deviceId),
        gte(dayPlans.createdAt, start),
        lt(dayPlans.createdAt, end),
      ),
    ),
    routinesTicked: await countOf(
      routineDays,
      and(
        eq(routineDays.updatedByDevice, deviceId),
        eq(routineDays.status, 'done'),
        gte(routineDays.statusAt, start),
        lt(routineDays.statusAt, end),
      ),
    ),
    goals: await countOf(screenGoals, undefined),
    commands: await countOf(recipes, eq(recipes.kind, 'command')),
    shortcuts: await countOf(recipes, eq(recipes.kind, 'shortcut')),
  };
}
