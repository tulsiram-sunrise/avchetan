import type { ClientStore } from '@avchetan/db/sqlite';
import type { LocalDate, TimeZone } from '@avchetan/shared';
import { loadBriefFailure } from '../analysis/brief-schedule';
import { findDailyBrief } from '../analysis/daily-brief';
import { findWeeklyReview, weekSummary } from '../analysis/weekly-review';

/**
 * The daily brief and the weekly review on Days (docs/product/daily-brief.md,
 * docs/product/weekly-review.md), shared by both apps (see `queries/days.ts`).
 */

/** The day's brief, or null (none yet, or deleted). */
export function dailyBriefQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'brief', day] as const,
    queryFn: async () => {
      const brief = await findDailyBrief(store, day);
      return brief && brief.deletedAt === null ? brief : null;
    },
  };
}

/** Tasks that were due before `day` and are still open. */
export function rolledOverQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'rolled-over', day] as const,
    queryFn: () => store.queries.rolledOverTasks(store.db, { day, includePrivate: true }),
  };
}

/** Why the last brief couldn't be made, if it couldn't. */
export function briefFailureQuery(store: ClientStore) {
  return {
    queryKey: ['days', 'brief-failure'] as const,
    queryFn: () => loadBriefFailure(store),
  };
}

/** The numbers of the week ending `sunday`, read live. */
export function weekSummaryQuery(store: ClientStore, sunday: LocalDate, zone: TimeZone) {
  return {
    queryKey: ['days', 'week-summary', sunday, zone] as const,
    queryFn: () => weekSummary(store, { sunday, timeZone: zone }),
  };
}

/** The saved review of that week, or null (none yet, a thin week, or deleted). */
export function weeklyReviewQuery(store: ClientStore, sunday: LocalDate) {
  return {
    queryKey: ['days', 'weekly-review', sunday] as const,
    queryFn: async () => {
      const review = await findWeeklyReview(store, sunday);
      return review && review.deletedAt === null ? review : null;
    },
  };
}
