import {
  createTimeZoneCache,
  createUsageCounter,
  type DeviceDeps,
  type PendingProcessor,
  type TimeZoneCache,
  type UsageCounter,
} from '@avchetan/core';
import { type ClientStore, openClientStore } from '@avchetan/db/sqlite';
import { createLogger, localDate } from '@avchetan/shared';
import type { SyncEngine } from '@avchetan/sync';
import { tauriActionBus } from './native/action-bus';
import type { Platform } from './platform';
import { type ActionClient, createActionClient } from './services/actions';
import { type BriefService, createBriefService } from './services/brief';
import { type CaptureService, createCaptureService } from './services/capture';
import { createDeviceDeps } from './services/device';
import { createExtractionService } from './services/extraction';
import { createSyncService } from './services/sync';

const log = createLogger('app');

export type AppServices = {
  platform: Platform;
  store: ClientStore;
  capture: CaptureService;
  extraction: PendingProcessor;
  sync: SyncEngine;
  actions: ActionClient;
  timeZone: TimeZoneCache;
  /** What Ask, the brief and command reading in core need from this PC. */
  device: DeviceDeps;
  /** Started by the dock only. */
  brief: BriefService;
  /** What *What you use* counts, on this PC only. */
  usage: UsageCounter;
};

/** Wires the packages for one window: native database → client store → services. */
export async function openAppServices(platform: Platform): Promise<AppServices> {
  const started = performance.now();
  await platform.openDatabase();
  const store = await openClientStore({ executor: platform.sqlite });
  log.info('store ready', { durationMs: Math.round(performance.now() - started) });
  const timeZone = createTimeZoneCache(store);
  await timeZone.refresh();
  // Each needs the other: organizing queues a sync, and a sync may bring entries to organize.
  const extraction = createExtractionService(store, platform, () => sync.schedule());
  const sync = createSyncService(store, platform, extraction, timeZone);
  const device = createDeviceDeps(store, platform, timeZone.current);
  return {
    platform,
    store,
    timeZone,
    device,
    actions: createActionClient(tauriActionBus),
    capture: createCaptureService({
      store,
      timeZone: timeZone.current,
      afterCapture: () => {
        sync.schedule();
        return extraction.wake();
      },
    }),
    extraction,
    sync,
    brief: createBriefService({ device, platform, sync }),
    usage: createUsageCounter({
      store,
      today: () => localDate(store.clock.now(), timeZone.current()),
      nowMs: () => Date.now(),
    }),
  };
}
