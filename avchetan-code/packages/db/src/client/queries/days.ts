import { dayRange, type LocalDate, localDate, type TimeZone } from '@avchetan/shared';
import { and, asc, count, desc, eq, gte, inArray, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import { activities, rawLogs, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { type DataScope, notFromPrivateLog } from '../privacy';
import type { Activity } from '../repos/activities';
import type { RawLog } from '../repos/raw-logs';
import { openTaskWhere, type Task } from '../repos/tasks';
import { live } from '../synced';
import { notSystem, waitingOnSomeone } from './helpers';

/** Activities whose local date is `loggedDate`. */
export function activitiesOn(db: ClientDb, loggedDate: string): Promise<Activity[]> {
  return db
    .select()
    .from(activities)
    .where(and(live(activities), notSystem(), eq(activities.loggedDate, loggedDate)))
    .orderBy(asc(activities.occurredAt), asc(activities.createdAt));
}

/**
 * The entries of a local day (docs/product/days-view.md): typed that day, or with an activity
 * dated that day ("yesterday I ran" shows on both). Oldest first.
 */
export function dayEntries(
  db: ClientDb,
  options: { day: LocalDate; timeZone: TimeZone },
): Promise<RawLog[]> {
  return entriesBetween(db, { first: options.day, last: options.day, timeZone: options.timeZone });
}

/**
 * Entries of the days `first` to `last` (inclusive), oldest first: typed on one of them in
 * `timeZone`, or with an activity dated on one. One query for a week or a month.
 */
export function entriesBetween(
  db: ClientDb,
  options: { first: LocalDate; last: LocalDate; timeZone: TimeZone },
): Promise<RawLog[]> {
  const from = dayRange(options.first, options.timeZone).from;
  const to = dayRange(options.last, options.timeZone).to;
  const datedThatDay = db
    .select({ id: activities.rawLogId })
    .from(activities)
    .where(
      and(
        live(activities),
        gte(activities.loggedDate, options.first),
        lte(activities.loggedDate, options.last),
      ),
    );
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        or(
          and(gte(rawLogs.capturedAt, from), lt(rawLogs.capturedAt, to)),
          inArray(rawLogs.id, datedThatDay),
        ),
      ),
    )
    .orderBy(asc(rawLogs.capturedAt), asc(rawLogs.id));
}

export type DayTasks = { due: Task[]; done: Task[]; overdue: Task[] };

/**
 * A day's tasks: due that day (open first), finished that day, and, on today only, open tasks
 * that were due before it.
 */
export async function dayTasks(
  db: ClientDb,
  options: { day: LocalDate; today: LocalDate; timeZone: TimeZone },
): Promise<DayTasks> {
  const { from, to } = dayRange(options.day, options.timeZone);
  const [due, done, overdue] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(and(live(tasks), eq(tasks.dueDate, options.day)))
      .orderBy(
        sql`${tasks.completedAt} is not null or ${tasks.cancelledAt} is not null`,
        asc(tasks.createdAt),
      ),
    db
      .select()
      .from(tasks)
      .where(and(live(tasks), gte(tasks.completedAt, from), lt(tasks.completedAt, to)))
      .orderBy(asc(tasks.completedAt)),
    options.day === options.today
      ? db
          .select()
          .from(tasks)
          .where(and(live(tasks), openTaskWhere(), lt(tasks.dueDate, options.today)))
          .orderBy(asc(tasks.dueDate), asc(tasks.createdAt))
      : Promise.resolve([]),
  ]);
  // A task due and finished the same day is listed once, under due.
  const dueIds = new Set(due.map((task) => task.id));
  return { due, done: done.filter((task) => !dueIds.has(task.id)), overdue };
}

export type MonthDay = { categoryIds: string[]; unorganized: boolean };

/**
 * What each day of a range had, for the calendar's dots: the categories of its activities, most
 * used first, and whether an entry typed that day has nothing organized from it (yet): no
 * activity and no task. Days without anything are left out. Dates are inclusive.
 */
export async function monthDots(
  db: ClientDb,
  options: { from: LocalDate; to: LocalDate; timeZone: TimeZone },
): Promise<Map<LocalDate, MonthDay>> {
  const start = dayRange(options.from, options.timeZone).from;
  const end = dayRange(options.to, options.timeZone).to;
  const [byCategory, typed] = await Promise.all([
    db
      .select({ day: activities.loggedDate, categoryId: activities.categoryId, value: count() })
      .from(activities)
      .where(
        and(
          live(activities),
          notSystem(),
          gte(activities.loggedDate, options.from),
          lte(activities.loggedDate, options.to),
        ),
      )
      .groupBy(activities.loggedDate, activities.categoryId)
      .orderBy(asc(activities.loggedDate), desc(count()), asc(activities.categoryId)),
    db
      .select({
        capturedAt: rawLogs.capturedAt,
        // Spelled out: Drizzle prints unqualified column names inside a raw subquery. A task
        // counts too: "call the plumber tomorrow" is organized when it becomes only a task.
        organized: sql<number>`(exists (select 1 from activities a where a.raw_log_id = raw_logs.id and a.deleted_at is null) or exists (select 1 from tasks t where t.raw_log_id = raw_logs.id and t.deleted_at is null))`,
      })
      .from(rawLogs)
      .where(and(live(rawLogs), gte(rawLogs.capturedAt, start), lt(rawLogs.capturedAt, end))),
  ]);
  const days = new Map<LocalDate, MonthDay>();
  const dayOf = (day: LocalDate) => {
    let entry = days.get(day);
    if (!entry) {
      entry = { categoryIds: [], unorganized: false };
      days.set(day, entry);
    }
    return entry;
  };
  for (const row of byCategory) dayOf(row.day).categoryIds.push(row.categoryId);
  for (const row of typed) {
    if (!row.organized) dayOf(localDate(row.capturedAt, options.timeZone)).unorganized = true;
  }
  return days;
}

/**
 * Open tasks that were due on `day` or before: the daily brief's rolled-over tasks
 * (docs/product/daily-brief.md). Read live, so a task done or moved since leaves the list.
 * Tasks you wait on someone for are not your work and stay out (people-and-promises.md).
 */
export function rolledOverTasks(
  db: ClientDb,
  options: DataScope & { day: LocalDate },
): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        live(tasks),
        openTaskWhere(),
        lte(tasks.dueDate, options.day),
        notInArray(tasks.id, waitingOnSomeone(db)),
        options.includePrivate ? undefined : notFromPrivateLog(db, tasks),
      ),
    )
    .orderBy(asc(tasks.dueDate), asc(tasks.createdAt));
}
