import {
  dismissedPairsQuery,
  entriesToRecheckQuery,
  peopleQuery,
  personEntriesQuery,
  personQuery,
  promiseLinksQuery,
  runWrite,
  waitingDueQuery,
} from '@avchetan/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { writeContext } from '../services/writes';
import { useServices } from '../services-context';
import { useToday } from './days';
import { useAction, useWrite } from './entries';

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

export function usePromiseLinks() {
  const { store } = useServices();
  return useQuery(promiseLinksQuery(store));
}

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

export const useDismissPair = () =>
  useWrite((store, pair: { a: string; b: string }) =>
    store.write((tx) => store.people.dismissPair(tx, pair, store.clock.now())),
  );

export const useRenamePerson = () => useAction('entity.rename');

export const useMergePerson = () => useAction('entity.merge');

/** "Promise to…" / "Waiting on…": a known person by ID, or a new name. */
export const useLinkPromise = () => useAction('promise.link');

/** "Not a promise": the task stays. */
export const useUnlinkPromise = () => useAction('promise.unlink');

/** Older entries that may hold promises the old prompt didn't mark. */
export function useEntriesToRecheck() {
  const { store } = useServices();
  return useQuery(entriesToRecheckQuery(store));
}

/** Organizes them again with the current prompt, in the background. */
export const useRecheckPromises = () =>
  useWrite((store, _: undefined) => runWrite(writeContext(store), 'people.recheckPromises', {}));
