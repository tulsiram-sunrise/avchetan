import { createPendingProcessor, llmDepsFor, type PendingProcessor } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger, toAppError } from '@avchetan/shared';
import { emitAppEvent } from '../native/events';
import type { Platform } from '../platform';

const log = createLogger('extraction');

const DATA_TABLES = [
  'raw_logs',
  'activities',
  'tasks',
  'categories',
  'tags',
  'projects',
  'context_rules',
  'entities',
  'routines',
  'routine_days',
  'day_plans',
  'plan_items',
  'screen_buckets',
  'screen_days',
  'focus_blocks',
  'screen_ignored_apps',
  'screen_goals',
  'recipes',
];

/** Other windows refetch; the tray shows the new pending count. */
export async function announce(store: ClientStore, platform: Platform): Promise<void> {
  try {
    await emitAppEvent('logs:changed', { tables: [...DATA_TABLES] });
    await platform.shell.setTrayPending(await store.queries.pendingCount(store.db));
  } catch (error) {
    log.warn('could not announce extraction', { code: toAppError(error).code });
  }
}

/** Wires the processor to this platform. Only the dock starts it, as it never closes. */
export function createExtractionService(
  store: ClientStore,
  platform: Platform,
  onChange: () => void,
): PendingProcessor {
  const { network, scheduler } = platform;
  return createPendingProcessor({
    store,
    network,
    scheduler,
    llm: llmDepsFor(store, platform),
    onChange: () => {
      void announce(store, platform);
      onChange();
    },
  });
}
