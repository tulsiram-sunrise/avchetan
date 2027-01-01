import type { LocalDate } from '@avchetan/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { type DataScope, notFromPrivateLog } from '../privacy';
import { openTaskWhere, type Task } from '../repos/tasks';
import { live } from '../synced';
import { waitingOnSomeone } from './helpers';

/** Finished tasks, most recent first. */
export function completedTasks(db: ClientDb, limit = 50): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(and(live(tasks), isNotNull(tasks.completedAt)))
    .orderBy(desc(tasks.completedAt))
    .limit(limit);
}

/** Rows a long list shows at first, and adds with each "Show more" (finding-and-using-data.md §9). */
export const LIST_PAGE = 50;

/**
 * The Tasks page's groups, in page order (finding-and-using-data.md §9: long lists show 50 rows,
 * then "Show more"). Tasks someone owes you (an `owed_by` mention) are in `waiting` only.
 */
export const TASK_GROUPS = ['overdue', 'today', 'upcoming', 'undated', 'waiting', 'done'] as const;

export type TaskGroup = (typeof TASK_GROUPS)[number];

function taskGroupWhere(db: ClientDb, group: TaskGroup, today: LocalDate) {
  // A person deleted (or merged away) no longer holds the task in *Waiting on others*.
  const waiting = inArray(tasks.id, waitingOnSomeone(db));
  const open = and(openTaskWhere(), sql`not ${waiting}`);
  switch (group) {
    case 'overdue':
      return and(open, lt(tasks.dueDate, today));
    case 'today':
      return and(open, eq(tasks.dueDate, today));
    case 'upcoming':
      return and(open, sql`${tasks.dueDate} > ${today}`);
    case 'undated':
      return and(open, isNull(tasks.dueDate));
    case 'waiting':
      return and(openTaskWhere(), waiting);
    case 'done':
      return or(isNotNull(tasks.completedAt), isNotNull(tasks.cancelledAt));
  }
}

/** How many tasks each group holds. */
export async function taskGroupCounts(
  db: ClientDb,
  today: LocalDate,
): Promise<Record<TaskGroup, number>> {
  const count = (group: TaskGroup) =>
    sql<number>`coalesce(sum(case when ${taskGroupWhere(db, group, today)} then 1 else 0 end), 0)`;
  const row = await db
    .select({
      overdue: count('overdue'),
      today: count('today'),
      upcoming: count('upcoming'),
      undated: count('undated'),
      waiting: count('waiting'),
      done: count('done'),
    })
    .from(tasks)
    .where(live(tasks))
    .get();
  return Object.fromEntries(
    TASK_GROUPS.map((group) => [group, Number(row?.[group] ?? 0)]),
  ) as Record<TaskGroup, number>;
}

/** The first `limit` tasks of a group: by due date (undated: oldest first), done newest first. */
export function tasksInGroup(
  db: ClientDb,
  options: { group: TaskGroup; today: LocalDate; limit: number },
): Promise<Task[]> {
  const order =
    options.group === 'done'
      ? [desc(sql`coalesce(${tasks.completedAt}, ${tasks.cancelledAt})`), desc(tasks.id)]
      : [sql`${tasks.dueDate} is null`, asc(tasks.dueDate), asc(tasks.createdAt), asc(tasks.id)];
  return db
    .select()
    .from(tasks)
    .where(and(live(tasks), taskGroupWhere(db, options.group, options.today)))
    .orderBy(...order)
    .limit(options.limit);
}

/** Open tasks: dated ones by due date first, then undated ones, oldest first. */
export function openTasks(db: ClientDb, limit = 500): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(and(live(tasks), openTaskWhere()))
    .orderBy(sql`${tasks.dueDate} is null`, asc(tasks.dueDate), asc(tasks.createdAt))
    .limit(limit);
}

/** Open tasks overdue or due by `date`, oldest first, without those you wait on someone for. */
export function tasksDueBy(db: ClientDb, date: LocalDate): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        live(tasks),
        openTaskWhere(),
        lte(tasks.dueDate, date),
        sql`not ${inArray(tasks.id, waitingOnSomeone(db))}`,
      ),
    )
    .orderBy(asc(tasks.dueDate), asc(tasks.createdAt));
}

/** Tasks finished in [from, to) (UTC instants), with private ones left out unless allowed. */
export function tasksCompletedBetween(
  db: ClientDb,
  options: DataScope & { from: string; to: string },
): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        live(tasks),
        gte(tasks.completedAt, options.from),
        lt(tasks.completedAt, options.to),
        options.includePrivate ? undefined : notFromPrivateLog(db, tasks),
      ),
    )
    .orderBy(asc(tasks.completedAt));
}
