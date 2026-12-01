import { loadBriefSettings, loadExtractionMode, type PendingProcessor } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { systemTimeZone } from '@avchetan/shared';
import { createSyncEngine, type SyncDevice, type SyncEngine } from '@avchetan/sync';
import { discoverHubs } from '../../modules/hub-discovery';
import type { Platform } from '../platform';
import { refreshAll } from '../query-client';
import { usePullProgress } from '../stores/pull-progress';
import { scheduleNotifications } from './notifications';

/**
 * Pulled changes per page, each applied in one transaction. Smaller than the server's 500, so the
 * screen's own reads wait less between pages of a long first download.
 */
const PULL_PAGE_SIZE = 200;

/** What the hub keeps about this phone when it pairs; each sync adds its zone and brief time. */
export async function thisPhone(store: ClientStore): Promise<SyncDevice> {
  return {
    name: 'Android phone',
    platform: 'android',
    extractionMode: await loadExtractionMode(store),
  };
}

/** Wires the engine to this platform. */
export function createSyncService(
  store: ClientStore,
  platform: Platform,
  extraction: PendingProcessor,
): SyncEngine {
  const { fetch, secrets, network, scheduler } = platform;
  return createSyncEngine({
    store,
    fetch,
    // When no known address answers: the hub announcing itself on this network (§15).
    discover: () => discoverHubs(),
    secrets,
    network,
    scheduler,
    // Read each cycle, so switching who organizes entries tells the hub at the next sync.
    // The zone and brief time tell the hub when to make a brief no device made.
    device: async () => {
      const brief = await loadBriefSettings(store);
      return {
        ...(await thisPhone(store)),
        timeZone: systemTimeZone(),
        briefTime: brief.enabled ? brief.time : null,
      };
    },
    onSynced: () => {
      refreshAll();
      // Chores ticked on another device take back this evening's notification.
      void scheduleNotifications(store);
      void extraction.wake();
    },
    onPullProgress: (progress) => usePullProgress.getState().setProgress(progress),
    pullPageSize: PULL_PAGE_SIZE,
  });
}
