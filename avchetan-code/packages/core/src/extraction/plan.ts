import type { ExtractionPlan } from '@avchetan/db/sqlite';

/** A plan that makes nothing, to fill in. */
export const emptyPlan = (rawLogId: string): ExtractionPlan => ({
  rawLogId,
  status: 'skipped',
  model: null,
  version: null,
  activities: [],
  tasks: [],
  logTagPaths: [],
  entities: [],
  newCategory: null,
  categorySuggestion: null,
  choreTicks: [],
});
