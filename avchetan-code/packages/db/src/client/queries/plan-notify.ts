import type { LocalDate } from '@avchetan/shared';
import { and, asc, eq, gte } from 'drizzle-orm';
import { dayPlans } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';

/** More plans than this ahead wait until a device looks again. */
const MAX_PLANS = 14;

/** The days from `first` on whose plan has *Notify me at each start* on, soonest first. */
export async function notifyingPlanDates(db: ClientDb, first: LocalDate): Promise<LocalDate[]> {
  const rows = await db
    .select({ date: dayPlans.planDate })
    .from(dayPlans)
    .where(and(live(dayPlans), eq(dayPlans.notify, true), gte(dayPlans.planDate, first)))
    .orderBy(asc(dayPlans.planDate))
    .limit(MAX_PLANS);
  return rows.map(({ date }) => date);
}
