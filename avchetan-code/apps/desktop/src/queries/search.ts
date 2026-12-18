import { searchEntriesQuery, searchPeopleQuery, searchTasksQuery } from '@avchetan/core';
import type { SearchFilters } from '@avchetan/db/sqlite';
import { similarEntries } from '@avchetan/sync';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServices } from '../services-context';
import { useToday } from './days';

/**
 * Plain search (docs/product/finding-and-using-data.md#1-plain-search) over the local index.
 * Keyed by the table each group reads, so `logs:changed` refreshes them. The main window only
 * shows anything while unlocked, so private entries are included, as on every page here.
 */
const local = { includePrivate: true } as const;

export { SEARCH_PAGE } from '@avchetan/core';

export function useSearchEntries(text: string, filters: SearchFilters, limit: number) {
  const { store } = useServices();
  return useQuery({
    ...searchEntriesQuery(store, text, filters, limit),
    enabled: text.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useSearchTasks(text: string, filters: SearchFilters, limit: number) {
  const { store } = useServices();
  return useQuery({
    ...searchTasksQuery(store, text, filters, limit),
    enabled: text.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

/** People aren't narrowed by filters, so the page shows them only without any. */
export function useSearchPeople(text: string, limit: number, enabled: boolean) {
  const { store } = useServices();
  const today = useToday();
  return useQuery({
    ...searchPeopleQuery(store, text, limit, today),
    enabled: enabled && text.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

/**
 * The hub's *Similar entries*: loaded after the word results (`wordIds` set), which it never
 * holds up. `null` data means no section: offline, no hub, or the hub has search off.
 */
export function useSimilarEntries(
  text: string,
  filters: SearchFilters,
  wordIds: readonly string[] | undefined,
) {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: ['raw_logs', 'similar', text, filters],
    queryFn: () => {
      if (!platform.network.isOnline()) return null;
      return similarEntries(
        { store, fetch: platform.fetch, secrets: platform.secrets },
        { ...local, text, filters, exclude: new Set(wordIds) },
      );
    },
    enabled: text.trim().length > 0 && wordIds !== undefined,
  });
}

/** How many matches `/find` shows in the capture box. */
export const DOCK_FIND_SHOWN = 5;

/** `/find words` in the capture box: the first word matches, newest first. */
export function useDockFind(words: string) {
  const { store } = useServices();
  return useQuery({
    queryKey: ['raw_logs', 'dock-find', words],
    queryFn: () =>
      store.search.searchEntries(store.db, { ...local, text: words, limit: DOCK_FIND_SHOWN }),
    enabled: words.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}
