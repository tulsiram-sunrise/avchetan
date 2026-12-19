import type { ClientStore, SearchFilters } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';

/**
 * Plain search (docs/product/finding-and-using-data.md#1-plain-search) over the device's own
 * index, shared by both apps (see `queries/days.ts`). The hub's *Similar entries* stays in each
 * app: it goes through the sync client. Private entries are included: the app's lock hides them.
 */
const local = { includePrivate: true } as const;

/** Rows a group shows at first, and adds with each "Show more". */
export const SEARCH_PAGE = 50;

/** Matching entries with their categories and tags; `more` when "Show more" has more to add. */
export function searchEntriesQuery(
  store: ClientStore,
  text: string,
  filters: SearchFilters,
  limit: number,
) {
  return {
    queryKey: ['raw_logs', 'search', text, filters, limit] as const,
    queryFn: async () => {
      // One more than shown tells whether "Show more" has anything to add.
      const hits = await store.search.searchEntries(store.db, {
        ...local,
        text,
        filters,
        limit: limit + 1,
      });
      const shown = hits.slice(0, limit);
      const logIds = shown.map((hit) => hit.log.id);
      const extracted = await store.queries.extractedFrom(store.db, logIds);
      const tagPaths = await store.queries.tagPathsOf(store.db, {
        rawLogIds: logIds,
        activityIds: extracted.activities.map((activity) => activity.id),
      });
      return {
        hits: shown.map((hit) => {
          const activities = extracted.activities.filter((a) => a.rawLogId === hit.log.id);
          const tags = new Set([
            ...(tagPaths.get(hit.log.id) ?? []),
            ...activities.flatMap((activity) => tagPaths.get(activity.id) ?? []),
          ]);
          return {
            ...hit,
            categoryIds: [...new Set(activities.map((activity) => activity.categoryId))],
            tags: [...tags].sort(),
          };
        }),
        more: hits.length > limit,
      };
    },
  };
}

export function searchTasksQuery(
  store: ClientStore,
  text: string,
  filters: SearchFilters,
  limit: number,
) {
  return {
    queryKey: ['tasks', 'search', text, filters, limit] as const,
    queryFn: async () => {
      const hits = await store.search.searchTasks(store.db, {
        ...local,
        text,
        filters,
        limit: limit + 1,
      });
      return { hits: hits.slice(0, limit), more: hits.length > limit };
    },
  };
}

/** People aren't narrowed by filters, so the apps show them only without any. */
export function searchPeopleQuery(
  store: ClientStore,
  text: string,
  limit: number,
  today: LocalDate,
) {
  return {
    queryKey: ['entities', 'search', text, limit, today] as const,
    queryFn: async () => {
      const people = await store.people.searchPeople(store.db, {
        ...local,
        text,
        today,
        limit: limit + 1,
      });
      return { people: people.slice(0, limit), more: people.length > limit };
    },
  };
}
