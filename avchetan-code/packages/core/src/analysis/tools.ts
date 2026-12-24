import type { ClientStore, DataScope } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import { toolContext } from './tool-context';
import { entryTools } from './tools-entries';
import { taskTools } from './tools-tasks';

export {
  type Citations,
  createCitations,
  normalizeCitations,
  type SearchHistory,
  savedAt,
} from './tool-helpers';

import type { Citations, SearchHistory } from './tool-helpers';

/**
 * Read-only tools the model answers from. `scope` decides whether private entries are visible:
 * they never are when the model is a cloud one, whatever the question.
 */
export function createAnalysisTools(
  store: ClientStore,
  context: {
    scope: DataScope;
    today: LocalDate;
    citations: Citations;
    searchHistory?: SearchHistory | undefined;
  },
) {
  const shared = toolContext(store, context);
  // In the order the model has always seen them.
  const { get_logs, ...entries } = entryTools(shared);
  const { screen_time, ...tasks } = taskTools(shared);
  return { ...entries, ...tasks, get_logs, screen_time };
}
