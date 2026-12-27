import type { SqliteExecutor } from '@avchetan/db/sqlite';
import {
  type HttpFetch,
  type NetworkMonitor,
  type Scheduler,
  type SecretStore,
  TimerScheduler,
  withRequestLog,
  withStandardFailures,
} from '@avchetan/shared';
import { invoke } from '@tauri-apps/api/core';
import { createDataFiles, type DataFiles } from '../native/data-files';
import { createNativeFetch, type RawInvoke } from '../native/http';
import { createHub, type Hub } from '../native/hub';
import type { Invoke } from '../native/ipc';
import { createLock, type Lock } from '../native/lock';
import { createNearby, type Nearby } from '../native/nearby';
import { createHubNetwork, type HubNetworkControl } from '../native/network';
import { createScreenTime, type ScreenTime } from '../native/screen-time';
import { TauriSecretStore } from '../native/secrets';
import { createShell, type Shell } from '../native/shell';
import { createTauriSqliteExecutor, openNativeDatabase } from '../native/sqlite';
import { createVoice, type Voice } from '../native/voice';
import { BrowserNetworkMonitor } from './browser-network';

/** Every platform capability the app uses, built once per window (docs/patterns/platform-adapters.md). */
export type Platform = {
  openDatabase(): Promise<{ path: string }>;
  sqlite: SqliteExecutor;
  secrets: SecretStore;
  network: NetworkMonitor;
  scheduler: Scheduler;
  /**
   * Goes through Rust, as the app rather than a web page (webview fetch would be blocked by
   * CORS), and only to the addresses this PC saved (src-tauri/src/commands/http.rs).
   */
  fetch: HttpFetch;
  /**
   * For a screen that reaches an address before it is saved, pairing or testing an AI service:
   * Rust allows that address for a while.
   */
  fetchForNow: HttpFetch;
  shell: Shell;
  files: DataFiles;
  /** The Home Hub this app can run (ADR-0024). */
  hub: Hub;
  hubNetwork: HubNetworkControl;
  /** Shows this PC to phones over Bluetooth (screen-time-goals.md §4). */
  nearby: Nearby;
  /** Microphone, offline Whisper and speech models (voice-capture.md). */
  voice: Voice;
  /** The app lock and Windows Hello (app-lock.md). */
  lock: Lock;
  /** Screen time's collector (screen-time.md §2). */
  screenTime: ScreenTime;
};

export function createTauriPlatform(call: Invoke = invoke): Platform {
  // The same `invoke`; its raw-body form takes bytes and headers.
  const raw = call as RawInvoke;
  const fetchVia = (allowForNow: boolean) =>
    withRequestLog(withStandardFailures(createNativeFetch(raw, { allowForNow })));
  return {
    openDatabase: () => openNativeDatabase(call),
    sqlite: createTauriSqliteExecutor(call),
    secrets: new TauriSecretStore(call),
    network: new BrowserNetworkMonitor(),
    scheduler: new TimerScheduler(),
    fetch: fetchVia(false),
    fetchForNow: fetchVia(true),
    shell: createShell(call),
    files: createDataFiles(call),
    hub: createHub(call),
    hubNetwork: createHubNetwork(call),
    nearby: createNearby(call),
    voice: createVoice(call),
    lock: createLock(call),
    screenTime: createScreenTime(call),
  };
}
