import type { ClientStore } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import { EXTRACTION_PROMPT_VERSION } from '../extraction/extract';

/**
 * People and promises (docs/product/people-and-promises.md), shared by both apps (see
 * `queries/days.ts`). Reads include private entries: they stay on the device.
 */
const local = { includePrivate: true } as const;

export function peopleQuery(store: ClientStore, today: LocalDate) {
  return {
    queryKey: ['entities', 'people', today] as const,
    queryFn: () => store.people.listPeople(store.db, { ...local, today }),
  };
}

export function personQuery(store: ClientStore, id: string, today: LocalDate) {
  return {
    queryKey: ['entities', 'person', id, today] as const,
    queryFn: async () =>
      (await store.people.personDetail(store.db, { ...local, id, today })) ?? null,
  };
}

/** A person's entries, in the order of `rawLogIds`. */
export function personEntriesQuery(store: ClientStore, rawLogIds: readonly string[]) {
  return {
    queryKey: ['entities', 'person-entries', rawLogIds] as const,
    queryFn: async () => {
      const logs = await store.queries.logsById(store.db, rawLogIds, local);
      const order = new Map(rawLogIds.map((id, index) => [id, index]));
      return logs.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
  };
}

/** Every task's promise links: *Promise to Rahul*, *Waiting on Aman*. */
export function promiseLinksQuery(store: ClientStore) {
  return {
    queryKey: ['entities', 'promise-links'] as const,
    queryFn: () => store.people.promiseLinks(store.db),
  };
}

/** Tasks you wait on someone for, due on `day` or before: the brief lists them apart. */
export function waitingDueQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['entities', 'waiting-due', day] as const,
    queryFn: () => store.people.waitingDue(store.db, { ...local, day }),
  };
}

/** The same-person pairs answered with No. */
export function dismissedPairsQuery(store: ClientStore) {
  return {
    queryKey: ['settings', 'people.dismissedPairs'] as const,
    queryFn: () => store.people.loadDismissedPairs(store.db),
  };
}

/** Older entries that may hold promises the old prompt didn't mark. */
export function entriesToRecheckQuery(store: ClientStore) {
  return {
    queryKey: ['entities', 'recheck'] as const,
    queryFn: () =>
      store.people.entriesToRecheckForPromises(store.db, { version: EXTRACTION_PROMPT_VERSION }),
  };
}
