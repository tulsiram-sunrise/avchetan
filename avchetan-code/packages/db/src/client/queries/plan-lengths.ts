import type { LocalDate } from '@avchetan/shared';
import { and, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { activities, dayPlans, planItems, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';
import { notSystem } from './helpers';

/** Enough to find the last few of anything done now and then, read in one go. */
const MAX_SAMPLES = 2000;

/**
 * How long things took, newest first, for the day planner's guesses
 * (docs/product/day-planner.md#how-long-things-take): activities logged with a duration and planned items
 * whose length was corrected. They are matched on this device and never sent anywhere.
 */
export async function lengthSamples(
  db: ClientDb,
  since: LocalDate,
): Promise<{ title: string; minutes: number }[]> {
  const minutes = sql<number>`json_extract(${activities.metrics}, '$.duration_min')`;
  const logged = await db
    .select({ title: activities.title, minutes, date: activities.loggedDate })
    .from(activities)
    .where(
      and(live(activities), notSystem(), gte(activities.loggedDate, since), sql`${minutes} > 0`),
    )
    .orderBy(desc(activities.loggedDate), desc(activities.createdAt))
    .limit(MAX_SAMPLES);
  const planned = await db
    .select({
      title: planItems.title,
      taskTitle: tasks.title,
      minutes: planItems.actualMin,
      date: dayPlans.planDate,
    })
    .from(planItems)
    .innerJoin(dayPlans, eq(dayPlans.id, planItems.planId))
    .leftJoin(tasks, eq(tasks.id, planItems.taskId))
    .where(and(live(planItems), isNotNull(planItems.actualMin), gte(dayPlans.planDate, since)))
    .orderBy(desc(dayPlans.planDate), desc(planItems.startMin))
    .limit(MAX_SAMPLES);
  const corrected = planned.flatMap(({ taskTitle, title, minutes: took, date }) => {
    const name = taskTitle ?? title;
    return name === null || took === null ? [] : [{ title: name, minutes: took, date }];
  });
  return [...corrected, ...logged]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ title, minutes: took }) => ({ title, minutes: took }));
}
