import { loadBriefSettings, loadExtractionMode, type PendingProcessor } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger } from '@avchetan/shared';
import {
  checkRecoveryKeyWithHub,
  createSyncEngine,
  followRecoveryKey,
  type SyncDevice,
  type SyncEngine,
} from '@avchetan/sync';
import type { Platform } from '../platform';
import { announce } from './extraction';
import type { TimeZoneCache } from './time-zone';

const log = createLogger('sync');

/** What the hub keeps about this PC when it pairs; each sync adds its zone and brief time. */
export async function thisPc(store: ClientStore): Promise<SyncDevice> {
  return {
    name: 'Windows PC',
    platform: 'windows',
    extractionMode: await loadExtractionMode(store),
  };
}

/** Wires the engine to this platform. Only the dock starts it, as it never closes. */
export function createSyncService(
  store: ClientStore,
  platform: Platform,
  extraction: PendingProcessor,
  timeZone: TimeZoneCache,
): SyncEngine {
  const { fetch, secrets, network, scheduler } = platform;
  // A PC may make a new recovery key while this one runs (ADR-0037): take this PC's copy, then
  // keep the database key's copy encrypted to it (db_crypt.rs). A key this PC made but never
  // showed (the hub's answer was lost) opens the main window, which shows it once.
  const followKey = followRecoveryKey(
    () => checkRecoveryKeyWithHub({ store, secrets, fetch }),
    (state) => {
      void platform.files
        .encryptionStatus()
        .catch(() => log.warn('could not check the database encryption'));
      if (state === 'show_once') {
        void platform.shell
          .openMain('timeline')
          .catch(() => log.warn('could not open the recovery key screen'));
      }
    },
    () => Date.parse(store.clock.now()),
  );
  return createSyncEngine({
    store,
    fetch,
    secrets,
    network,
    scheduler,
    // Read every cycle: a PC set to let its hub organize (services/hub.ts) tells the hub so.
    // The zone and brief time tell the hub when to make a brief no device made.
    device: async () => {
      const brief = await loadBriefSettings(store);
      return {
        ...(await thisPc(store)),
        timeZone: timeZone.current(),
        briefTime: brief.enabled ? brief.time : null,
      };
    },
    onSynced: () => {
      void announce(store, platform);
      void extraction.wake();
      void followKey();
    },
  });
}
