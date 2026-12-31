import type { DevicePlatform, ExtractionMode } from '@avchetan/db';
import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type Cancel,
  createLogger,
  createLoop,
  type HttpFetch,
  type LoopRunResult,
  type NetworkMonitor,
  type Scheduler,
  type SecretStore,
  SyncError,
  toAppError,
} from '@avchetan/shared';
import { createApiClient } from './api-client';
import { loadCredentials, loadServerUrls } from './config';
import {
  type FoundServer,
  findServer,
  learnedDue,
  loadLearned,
  saveLearned,
  tryFound,
  usableLearned,
} from './find-server';
import { followServer } from './follow-server';
import type { DeviceCredentials } from './protocol';
import { pullChanges, pushOutbox, readRow } from './push-pull';
import { INITIAL_STATUS, type SyncState, type SyncStatus } from './status';
import { followHubVersion, heldBack } from './waiting-for-hub';

const log = createLogger('sync');

// Another device's change waits for this at most, so it stays well inside the 60 s target.
const POLL_MS = 30_000;
const DEBOUNCE_MS = 2_000;
const REGISTRATION = 'registration';

export type SyncDevice = {
  name: string;
  platform: DevicePlatform;
  extractionMode: ExtractionMode;
  /** For the hub's daily brief fallback: when this device's days end, and its brief time. */
  timeZone?: string;
  briefTime?: string | null;
};

export type SyncEngineDeps = {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
  network: NetworkMonitor;
  scheduler: Scheduler;
  /** Read every cycle: a changed device (say, its extraction mode) registers again. */
  device: SyncDevice | (() => Promise<SyncDevice>);
  /** Rows changed here, so the UI can refresh and the pending processor can look again. */
  onSynced?: () => void;
  /**
   * Looks for hubs on the local network (mDNS, §15) when no known address answers: addresses to
   * try, each of which must prove it is this device's hub (ADR-0033). The phone has it.
   */
  discover?: () => Promise<string[]>;
  /**
   * A long download (more than one page): changes taken so far of all there are, after each
   * page; null when it ends, however it ends. Only from servers that say what remains.
   */
  onPullProgress?: (progress: PullProgress | null) => void;
  /** Changes per pulled page, each applied in one transaction (the server allows up to 500). */
  pullPageSize?: number;
  /** Changes per pushed batch (the server allows up to 500); smaller in tests. */
  pushBatchSize?: number;
};

export type PullProgress = { done: number; total: number };

export type SyncEngine = {
  /** Sync soon, after local writes settle. Never awaited by a write. */
  schedule: () => void;
  /** Sync now, e.g. "Sync now", or the app coming back to the foreground. */
  syncNow: () => Promise<void>;
  start: () => void;
  stop: () => void;
};

/**
 * Outbox push and cursor pull (docs/architecture/sync-protocol.md). Runs in the background,
 * so nothing that captures or edits an entry ever waits on it.
 */
export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { store, fetch, secrets, network, scheduler } = deps;
  const loadDevice =
    typeof deps.device === 'function' ? deps.device : async () => deps.device as SyncDevice;
  let current = INITIAL_STATUS;
  let saved = '';
  let cancelDebounce: Cancel | null = null;

  /** Saved rather than sent, so any screen or window can read it. A cycle in progress isn't. */
  async function report(state: SyncState, changes: Partial<SyncStatus> = {}): Promise<void> {
    current = { ...current, ...changes, state };
    const next = JSON.stringify(current);
    if (state === 'syncing' || next === saved) return;
    saved = next;
    await store.sync.setState('status', next);
  }

  const clientAt = (baseUrl: string, credentials: DeviceCredentials) =>
    createApiClient({ fetch, baseUrl, credentials, now: () => store.clock.now() });

  async function cycle(
    baseUrl: string,
    serverId: string,
    credentials: DeviceCredentials,
  ): Promise<void> {
    const api = clientAt(baseUrl, credentials);
    const device = await loadDevice();
    // The server and what it knows of this device, so a change to either registers again.
    const registration = JSON.stringify({ serverId, device });
    if ((await store.sync.getState(REGISTRATION)) !== registration) {
      await api.register(device);
      await store.sync.setState(REGISTRATION, registration);
    }
    const { clockSkew } = await pushOutbox(store, api, deps.pushBatchSize);
    current = { ...current, clockSkew };
    // Rows set aside earlier that this app can read now, say after an update.
    const readable = await store.sync.retrySetAside(readRow);
    if (readable > 0) log.info('applied rows set aside earlier', { rows: readable });
    await pullChanges(store, api, {
      pageSize: deps.pullPageSize,
      onPullProgress: deps.onPullProgress,
    });
  }

  /**
   * Asks the hub for its current addresses, so the next sync can reach it directly where the
   * saved ones fail, such as a PC on the phone's hotspot (product/tasks-routines-reminders.md §15).
   */
  async function learnWhereHubIs(
    baseUrl: string,
    serverId: string,
    credentials: DeviceCredentials,
    saved: readonly string[],
  ): Promise<void> {
    try {
      const api = clientAt(baseUrl, credentials);
      const pairing = await api.pairing();
      if (pairing.serverId !== serverId) return;
      await saveLearned(store, usableLearned(pairing.urls, saved));
    } catch (error) {
      log.debug('could not learn the hub addresses', { code: toAppError(error).code });
    }
  }

  /** One sync with the hub found at `server`. */
  async function syncAt(
    server: FoundServer,
    credentials: DeviceCredentials,
    urls: readonly string[],
  ): Promise<LoopRunResult> {
    const { serverId } = server.health;
    try {
      await followServer(store, server.health, () =>
        clientAt(server.baseUrl, credentials).pairing(),
      );
      await followHubVersion(store, server.health.version);
      await cycle(server.baseUrl, serverId, credentials);
    } catch (error) {
      const { code } = toAppError(error);
      // The hub doesn't know this device's key (the hub's data was replaced), or a paired PC
      // removed this device (security spec §5).
      if (code === 'unauthorized' || code === 'device_removed') {
        await report('unauthorized', { errorCode: code });
        return 'idle';
      }
      // The hub refused the whole request: this device's clock is too far off (ADR-0035).
      if (code === 'clock_skew') current = { ...current, clockSkew: true };
      await report('failed', { errorCode: code });
      throw error;
    }

    if (learnedDue(await loadLearned(store), store.clock.now())) {
      await learnWhereHubIs(server.baseUrl, serverId, credentials, urls);
    }

    await report('synced', { errorCode: null, ...(await heldBack(store)) });
    deps.onSynced?.();
    return 'idle';
  }

  /**
   * The last try when no known address answered: hubs announcing themselves on this network.
   * One that proves itself is remembered with the learned addresses for next time.
   */
  async function discoverHub(
    urls: readonly string[],
    credentials: DeviceCredentials,
  ): Promise<FoundServer | null> {
    if (!deps.discover) return null;
    try {
      const found = usableLearned(await deps.discover(), urls);
      return await tryFound({ store, fetch }, credentials, found, urls);
    } catch (error) {
      log.debug('could not look for the hub on this network', { code: toAppError(error).code });
      return null;
    }
  }

  async function run(): Promise<LoopRunResult> {
    const urls = await loadServerUrls(store);
    if (urls.length === 0) {
      await report('not_configured');
      await store.sync.purgeStandalone();
      return 'idle';
    }
    const credentials = await loadCredentials(store, secrets);
    if (!credentials) {
      // Addresses but no key: a device that synced with protocol 1 (v0.5) and must pair again.
      await report('unauthorized', { errorCode: 'pair_again' });
      return 'idle';
    }
    if (!network.isOnline()) {
      await report('offline');
      return 'idle';
    }

    await report('syncing');
    const learned = await loadLearned(store);
    const server = await findServer({
      fetch,
      saved: urls,
      learned: usableLearned(learned?.urls ?? [], urls),
      expected: credentials.serverId,
      hubPublicKey: credentials.hubPublicKey,
    });
    if (server === 'bad_proof') {
      // Nothing was sent: the hub there can't prove it holds the key from pairing (ADR-0035).
      await report('unauthorized', { errorCode: 'unauthorized' });
      return 'idle';
    }
    if (server === 'wrong_server') {
      log.warn('a different server answered');
      await report('wrong_server', { errorCode: 'wrong_server' });
      return 'idle';
    }
    if (!server) {
      const discovered = await discoverHub(urls, credentials);
      if (discovered) return syncAt(discovered, credentials, urls);
      await report('server_unreachable', { errorCode: 'server_unreachable' });
      throw new SyncError('server_unreachable', 'No address of the server answered');
    }
    return syncAt(server, credentials, urls);
  }

  const loop = createLoop({
    name: 'sync',
    run,
    intervalMs: POLL_MS,
    backoff: { minMs: 2_000, maxMs: 300_000 },
    scheduler,
    log,
  });

  function schedule(): void {
    cancelDebounce?.();
    cancelDebounce = scheduler.after(DEBOUNCE_MS, () => {
      cancelDebounce = null;
      void loop.wake();
    });
  }

  let unsubscribe: (() => void) | null = null;
  return {
    schedule,
    syncNow: loop.wake,
    start() {
      unsubscribe ??= network.subscribe((online) => {
        if (!online) return;
        loop.resetBackoff();
        void loop.wake();
      });
      loop.start();
      void loop.wake();
    },
    stop() {
      unsubscribe?.();
      unsubscribe = null;
      cancelDebounce?.();
      cancelDebounce = null;
      loop.stop();
    },
  };
}
