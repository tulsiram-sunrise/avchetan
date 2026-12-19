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
