import {
  createUndoStack,
  createUsageCounter,
  createUsageRecorder,
  type DeviceDeps,
  type PendingProcessor,
  recheckMovedDaysOnce,
  recheckOlderEntriesOnce,
  startScreenTimeFolding,
  type UndoStack,
  type UsageCounter,
  type UsageRecorder,
} from '@avchetan/core';
import { type ClientStore, openClientStore, startRoutineDays } from '@avchetan/db/sqlite';
import { createLogger, localDate } from '@avchetan/shared';
import type { SyncEngine } from '@avchetan/sync';
import { AppState } from 'react-native';
import { androidUsage } from '../modules/screen-usage';
import { createExpoPlatform, type Platform } from './platform';
import { refreshAll } from './query-client';
import { type BriefService, createBriefService } from './services/brief';
import { type CaptureService, createCaptureService } from './services/capture';
import { startBackups } from './services/data';
import { createDeviceDeps } from './services/device';
import { createExtractionService } from './services/extraction';
import { scheduleNotifications } from './services/notifications';
import { createSyncService } from './services/sync';
import { appTimeZone, refreshTimeZone } from './services/time-zone';

const log = createLogger('app');

export type AppServices = {
  platform: Platform;
  store: ClientStore;
  capture: CaptureService;
  extraction: PendingProcessor;
  sync: SyncEngine;
  brief: BriefService;
  /** The phone's own screen time, while it is turned on (docs/product/phone-screen-time.md). */
  usage: UsageRecorder;
  /** What Ask, the brief and command reading in core need from this phone. */
  device: DeviceDeps;
  /** What `/undo` can take back, while the app runs (docs/product/command-mode.md). */
  undo: UndoStack;
  /** What *What you use* counts, on this phone only. */
  uses: UsageCounter;
};

/** Wires the packages: native database → client store → services. */
async function openAppServices(platform: Platform): Promise<AppServices> {
  const started = performance.now();
  const store = await openClientStore({ executor: platform.sqlite });
  log.info('store ready', { durationMs: Math.round(performance.now() - started) });
  // Before anything counts days: the zone chosen in More → Time zone.
  await refreshTimeZone(store).catch(() =>
    log.warn("could not read the time zone setting, using the phone's"),
  );
  // Each needs the other: organizing queues a sync, and a sync may bring entries to organize.
  const extraction = createExtractionService(store, platform, () => {
    refreshAll();
    // An entry may have ticked a chore, which takes it out of this evening's notification.
    void scheduleNotifications(store);
    // Off screen, Android has paused the timer the debounce waits on.
    if (AppState.currentState === 'active') sync.schedule();
    else void sync.syncNow();
  });
  const sync = createSyncService(store, platform, extraction);
  const device = createDeviceDeps(store, platform, appTimeZone);
  startBackups({ store, platform });
  // Once after the v0.5.0 update: past entries with money or sleep are organized again.
  // After v0.12.0, also those the old date check put on a wrong day.
  Promise.all([recheckOlderEntriesOnce(store), recheckMovedDaysOnce(store)])
    .then(([older, moved]) => {
      if (older + moved > 0) void extraction.wake();
    })
    .catch(() => log.warn('could not look for older entries to organize again'));
  // Today's routine days (ADR-0031), and the next day's once the date changes while open.
  startRoutineDays({
    store,
    scheduler: platform.scheduler,
    today: () => localDate(store.clock.now(), appTimeZone()),
    onMade: () => {
      refreshAll();
      void scheduleNotifications(store);
    },
  });
  // This phone's hours older than 90 days become days (ADR-0043).
  startScreenTimeFolding({
    store,
    scheduler: platform.scheduler,
    today: () => localDate(store.clock.now(), appTimeZone()),
    onFolded: refreshAll,
  });
  return {
    platform,
    store,
    capture: createCaptureService(store),
    extraction,
    sync,
    device,
    undo: createUndoStack(),
    uses: createUsageCounter({
      store,
      today: () => localDate(store.clock.now(), appTimeZone()),
      nowMs: () => Date.now(),
    }),
    usage: createUsageRecorder({
      store,
      usage: androidUsage,
      timeZone: appTimeZone,
      nowMs: () => Date.now(),
    }),
    brief: createBriefService({ device, platform, sync }),
  };
}

let opening: Promise<AppServices> | null = null;

/**
 * The app's one set of services. The screens and the background task both ask for it, in either
 * order, and they must share a database connection and a processor. A failed open can be retried.
 */
export function getAppServices(): Promise<AppServices> {
  opening ??= createExpoPlatform()
    .then(openAppServices)
    .catch((error) => {
      opening = null;
      throw error;
    });
  return opening;
}
