import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger } from '@avchetan/shared';
import type { SyncStatus } from './status';

const log = createLogger('sync');

/**
 * Changes the hub refused because it didn't know their table wait without using up tries (R40);
 * once the hub answers with another version, they go out again.
 */
export async function followHubVersion(store: ClientStore, version: string): Promise<void> {
  if ((await store.sync.getState('hub_version')) === version) return;
  const again = await store.sync.retryWaitingForHub();
  if (again > 0) log.info('sending changes again to the updated hub', { rows: again });
  await store.sync.setState('hub_version', version);
}

/** What the outbox holds back, as the sync status shows it (status.ts). */
export async function heldBack(
  store: ClientStore,
): Promise<Pick<SyncStatus, 'stuck' | 'waitingForHub' | 'setAside'>> {
  return {
    stuck: await store.sync.stuckCount(),
    waitingForHub: await store.sync.waitingForHubCount(),
    setAside: await store.sync.setAsideCount(),
  };
}
