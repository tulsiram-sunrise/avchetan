import {
  dismissedPairsQuery,
  entriesToRecheckQuery,
  peopleQuery,
  personEntriesQuery,
  personQuery,
  promiseLinksQuery,
  waitingDueQuery,
} from '@avchetan/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../services-context';
import { useToday } from './days';

/** People and promises, with core's shared queries (core `queries/people.ts`). */

export function usePeople() {
  const { store } = useServices();
  const today = useToday();
  return useQuery(peopleQuery(store, today));
}

export function usePerson(id: string) {
  const { store } = useServices();
  const today = useToday();
  return useQuery(personQuery(store, id, today));
}

export function usePersonEntries(rawLogIds: readonly string[]) {
  const { store } = useServices();
  return useQuery({
    ...personEntriesQuery(store, rawLogIds),
    enabled: rawLogIds.length > 0,
    // "Show more" keeps the shown entries while the next ones load.
    placeholderData: keepPreviousData,
  });
}

/** Every task's promise links: *Promise to Rahul*, *Waiting on Aman*. */
export function usePromiseLinks() {
  const { store } = useServices();
  return useQuery(promiseLinksQuery(store));
}

/** Tasks you wait on someone for, due on `day` or before: the brief lists them apart. */
export function useWaitingDue(day: string) {
  const { store } = useServices();
  return useQuery(waitingDueQuery(store, day));
}

/** Same-person suggestions, without the pairs answered with No. */
export function useDuplicateSuggestions() {
  const { store } = useServices();
  const people = usePeople();
  const dismissed = useQuery(dismissedPairsQuery(store));
  const entities = (people.data ?? []).map((row) => row.entity);
  return dismissed.data ? store.people.duplicateSuggestions(entities, dismissed.data) : [];
}

export function useDismissPair() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pair: { a: string; b: string }) =>
      store.write((tx) => store.people.dismissPair(tx, pair, store.clock.now())),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: dismissedPairsQuery(store).queryKey }),
  });
}

/** Older entries that may hold promises the old prompt didn't mark. */
export function useEntriesToRecheck() {
  const { store } = useServices();
  return useQuery(entriesToRecheckQuery(store));
}
