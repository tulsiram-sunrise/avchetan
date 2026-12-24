/** Reads for people and promises (docs/product/people-and-promises.md). */

export {
  DISMISSED_PAIRS_SETTING,
  type DuplicatePair,
  dismissPair,
  duplicatePairKey,
  duplicateSuggestions,
  loadDismissedPairs,
} from './people/duplicates';
export { entitiesInLogs, findEntities, listPeople, searchPeople } from './people/lists';
export {
  entriesToRecheckForPromises,
  type PersonDetail,
  type PromiseDirection,
  type PromiseItem,
  type PromiseLink,
  type PromiseStatus,
  personDetail,
  promiseLinks,
  promises,
  waitingDue,
  waitingTaskIds,
} from './people/promises';
export type { EntitySummary, PersonSummary } from './people/summary';
