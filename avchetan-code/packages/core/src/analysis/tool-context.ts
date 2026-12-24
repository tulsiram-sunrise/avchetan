import {
  type ClientStore,
  type DataScope,
  type RawLog,
  type Task,
  taskState,
} from '@avchetan/db/sqlite';
import { type LocalDate, localDate } from '@avchetan/shared';
import { type Citations, clip, MAX_ROWS, type SearchHistory, savedAt } from './tool-helpers';

/** What every Ask tool reads with: the store, the scope, today, citations, and shared lookups. */
export function toolContext(
  store: ClientStore,
  context: {
    scope: DataScope;
    today: LocalDate;
    citations: Citations;
    searchHistory?: SearchHistory | undefined;
  },
) {
  const { scope, today, citations, searchHistory } = context;
  const { db, queries, people, repos } = store;
  const cite = (rawLogId: string | null) => (rawLogId ? citations.numberOf(rawLogId) : null);
  /**
   * A row from no entry (a task added by hand) gets no ref at all: given `ref: null`, a model
   * cited another entry's number for it (v0.7.0 Day 4 live eval).
   */
  const refOf = (rawLogId: string | null) =>
    rawLogId ? { ref: citations.numberOf(rawLogId) } : {};
  /**
   * An open task past its due date says "overdue": asked for overdue tasks, a model read "open"
   * as "not overdue" and answered that there were none (v0.7.0 Day 4 live eval).
   */
  const stateOf = (task: Pick<Task, 'completedAt' | 'cancelledAt' | 'dueDate'>) => {
    const state = taskState(task);
    return state === 'open' && task.dueDate !== null && task.dueDate < today ? 'overdue' : state;
  };

  /** The category IDs behind a slug: several, when categories were merged. */
  async function categoryIds(slug: string): Promise<string[]> {
    const rows = await repos.categories.listResolved(db);
    return rows.filter(({ resolved }) => resolved.slug === slug).map(({ id }) => id);
  }

  async function categoryName(): Promise<(id: string) => string> {
    const rows = await repos.categories.listResolved(db);
    const slugs = new Map(rows.map(({ id, resolved }) => [id, resolved.slug]));
    return (id) => slugs.get(id) ?? 'other';
  }

  /** "Yesterday my knee hurt" belongs to the day it happened, not the day it was typed. */
  async function dated(logs: readonly RawLog[], from?: string, to?: string) {
    const { activities } = await queries.extractedFrom(
      db,
      logs.map((log) => log.id),
    );
    const happenedOn = new Map(activities.map((row) => [row.rawLogId, row.loggedDate]));
    return logs
      .map((log) => ({
        log,
        date: happenedOn.get(log.id) ?? localDate(log.capturedAt, log.capturedTz),
      }))
      .filter(({ date }) => (!from || date >= from) && (!to || date <= to))
      .map(({ log, date }) => ({
        ref: citations.numberOf(log.id),
        date,
        saved: savedAt(log),
        text: clip(log.content),
      }));
  }

  /**
   * Activities matching the filters, newest first, filtered in the query. `cut`: there were
   * more than MAX_ROWS, so totals count only the newest.
   */
  async function matchingActivities(input: {
    category?: string | undefined;
    tag?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  }) {
    const ids = input.category ? await categoryIds(input.category) : undefined;
    if (ids?.length === 0) return { rows: [], cut: false };
    const rows = await queries.activitiesForAnalysis(db, {
      ...scope,
      from: input.from,
      to: input.to,
      categoryIds: ids,
      tagPath: input.tag,
      limit: MAX_ROWS,
    });
    return { rows, cut: rows.length === MAX_ROWS };
  }

  return {
    store,
    scope,
    today,
    citations,
    searchHistory,
    db,
    queries,
    people,
    repos,
    cite,
    refOf,
    stateOf,
    categoryIds,
    categoryName,
    dated,
    matchingActivities,
  };
}

export type ToolContext = ReturnType<typeof toolContext>;
