import {
  collectionEntriesQuery,
  collectionOpenTasksQuery,
  collectionSummaryQuery,
  entryTagsQuery,
} from '@avchetan/core';
import type { Collection } from '@avchetan/db/sqlite';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServices } from '../services-context';
import { useToday } from './days';

/** Tag and project pages, with core's shared queries (core `queries/collections.ts`). */

/** Every tag with how many links it has, by path. */
export function useTagList() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['tags', 'all'],
    queryFn: async () => {
      const [tags, usage] = await Promise.all([
        store.repos.tags.listAll(store.db),
        store.repos.tags.usage(store.db),
      ]);
      return tags.map((tag) => ({ ...tag, uses: usage.get(tag.id) ?? 0 }));
    },
  });
}

export function useProjectList() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['projects', 'active'],
    queryFn: () => store.repos.projects.listActive(store.db),
  });
}

export function useCollectionSummary(of: Collection) {
  const { store } = useServices();
  const today = useToday();
  return useQuery(collectionSummaryQuery(store, of, today));
}

export function useCollectionEntries(of: Collection, limit: number) {
  const { store } = useServices();
  // "Show more" keeps the shown entries while the next ones load.
  return useQuery({
    ...collectionEntriesQuery(store, of, limit),
    placeholderData: keepPreviousData,
  });
}

export function useCollectionOpenTasks(of: Collection, limit: number) {
  const { store } = useServices();
  return useQuery({
    ...collectionOpenTasksQuery(store, of, limit),
    placeholderData: keepPreviousData,
  });
}

const NO_TAGS: string[] = [];

/** Each entry's tags, its own and its activities' (the chips under an entry). */
export function useEntryTags(rawLogIds: readonly string[]): (rawLogId: string) => string[] {
  const { store } = useServices();
  const tags = useQuery({
    ...entryTagsQuery(store, rawLogIds),
    enabled: rawLogIds.length > 0,
    placeholderData: keepPreviousData,
  });
  return (rawLogId) => tags.data?.get(rawLogId) ?? NO_TAGS;
}

/** Every window rule, turned-off ones too: a project's **Recognised by** words are among them. */
export function useContextRules() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['context_rules'],
    queryFn: () => store.repos.contextRules.list(store.db),
  });
}
