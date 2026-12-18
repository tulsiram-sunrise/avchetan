import type { LocalDate } from '@avchetan/shared';
import {
  and,
  asc,
  count,
  desc,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { activities, llmRuns, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { type DataScope, notFromPrivateLog } from '../privacy';
import type { Activity } from '../repos/activities';
import { taggedIds } from '../search';
import { live } from '../synced';
import { notSystem } from './helpers';

/**
 * Activities newest first, for analysis. Dates are inclusive. Every filter is in the query, so
 * `limit` cuts only rows that match.
 */
export function activitiesForAnalysis(
  db: ClientDb,
  options: DataScope & {
    from?: string | undefined;
    to?: string | undefined;
    /** Any of these categories (a slug can name several, after a merge). */
    categoryIds?: readonly string[] | undefined;
    /** Tagged, or organized from a tagged entry; nested tags included. */
    tagPath?: string | undefined;
    limit: number;
  },
): Promise<Activity[]> {
  const { categoryIds, tagPath } = options;
  return db
    .select()
    .from(activities)
    .where(
      and(
        live(activities),
        notSystem(),
        options.from ? gte(activities.loggedDate, options.from) : undefined,
        options.to ? lte(activities.loggedDate, options.to) : undefined,
        categoryIds ? inArray(activities.categoryId, [...categoryIds]) : undefined,
        tagPath
          ? or(
              inArray(activities.id, taggedIds(db, 'activity', tagPath)),
              inArray(sql<string>`${activities.rawLogId}`, taggedIds(db, 'raw_log', tagPath)),
            )
          : undefined,
        options.includePrivate ? undefined : notFromPrivateLog(db, activities),
      ),
    )
    .orderBy(desc(activities.loggedDate), desc(activities.createdAt))
    .limit(options.limit);
}

/**
 * Tasks newest first, for analysis. Every filter is in the query, so `limit` cuts only rows
 * that match. Dates bound the due date: a task without one is left out when they are given.
 */
export function tasksForAnalysis(
  db: ClientDb,
  options: DataScope & {
    status?: 'open' | 'done' | 'cancelled' | 'overdue' | undefined;
    /** For `overdue`: open and due before this day. */
    today?: LocalDate | undefined;
    from?: LocalDate | undefined;
    to?: LocalDate | undefined;
    tagPath?: string | undefined;
    limit: number;
  },
) {
  const { status, tagPath } = options;
  const open = and(isNull(tasks.completedAt), isNull(tasks.cancelledAt));
  return db
    .select()
    .from(tasks)
    .where(
      and(
        live(tasks),
        status === 'done' ? isNotNull(tasks.completedAt) : undefined,
        status === 'cancelled'
          ? and(isNull(tasks.completedAt), isNotNull(tasks.cancelledAt))
          : undefined,
        status === 'open' || status === 'overdue' ? open : undefined,
        status === 'overdue' && options.today ? lt(tasks.dueDate, options.today) : undefined,
        options.from ? gte(tasks.dueDate, options.from) : undefined,
        options.to ? lte(tasks.dueDate, options.to) : undefined,
        tagPath
          ? or(
              inArray(tasks.id, taggedIds(db, 'task', tagPath)),
              inArray(sql<string>`${tasks.rawLogId}`, taggedIds(db, 'raw_log', tagPath)),
            )
          : undefined,
        options.includePrivate ? undefined : notFromPrivateLog(db, tasks),
      ),
    )
    .orderBy(desc(tasks.createdAt))
    .limit(options.limit);
}

/** Model calls and tokens per provider since an instant, for the usage summary. */
export function llmUsageSince(db: ClientDb, since: string) {
  return db
    .select({
      provider: llmRuns.provider,
      calls: count(),
      inputTokens: sql<number>`coalesce(sum(${llmRuns.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${llmRuns.outputTokens}), 0)`,
    })
    .from(llmRuns)
    .where(gte(llmRuns.createdAt, since))
    .groupBy(llmRuns.provider)
    .orderBy(asc(llmRuns.provider));
}
