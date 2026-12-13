import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  type ClaimOptions,
  createPendingProcessor,
  type LlmDeps,
  type ModelConfig,
  type PendingProcessor,
  PROVIDER_ADAPTERS,
} from '@avchetan/core';
import { type ClientStore, openClientStore } from '@avchetan/db/sqlite';
import {
  createLogger,
  type HttpFetch,
  type NetworkMonitor,
  type Scheduler,
  type SecretName,
  type SecretStore,
  TimerScheduler,
} from '@avchetan/shared';
import { createSyncEngine, loadSyncStatus, type SyncEngine, saveConnection } from '@avchetan/sync';
import { encodeKey, newKeyPair } from '@avchetan/sync/protocol';
import type { ServerDb } from '../db/client';
import { registerServerDevice, serverDeviceIdOf } from '../device-keys';
import { logsLeftWaiting } from './left-waiting';
import { createMemorySqliteExecutor, type DeviceDatabase, openFileSqlite } from './node-sqlite';

const log = createLogger('server-device');

/** Never resolved: requests go straight to the app's own fetch. */
const INTERNAL_URL = 'https://server.internal';
/** How many waiting logs to look at per run; the copy then picks the oldest claimable one. */
const CANDIDATES = 50;

export type ServerDeviceDeps = {
  /** The app's own fetch, so the device syncs without a network. */
  fetch: HttpFetch;
  db: ServerDb;
  serverId: string;
  /** The hub's data epoch (ADR-0025): a copy kept from another epoch is started again. */
  dataEpoch?: string;
  /**
   * Where the device keeps its copy across starts (`SERVER_DEVICE_FILE`, v0.7.0); without
   * it, the copy lives in memory and is pulled again at every start.
   */
  file?: string;
  /** The hub's public key: the device seals its requests to it, like any device. */
  hubPublicKey: Uint8Array;
  models: readonly ModelConfig[];
  graceMinutes: number;
  /** Use the user's corrections as examples (`EXTRACTION_LEARN_FROM_CORRECTIONS`). Default on. */
  learnFromCorrections?: boolean;
  llm: LlmDeps;
  scheduler?: Scheduler;
  /** Injectable for tests. */
  wallClock?: () => number;
};

export type ServerDeviceHealth = { errorCode: string | null; okAt: string };

export type ServerDevice = {
  store: ClientStore;
  engine: SyncEngine;
  processor: PendingProcessor;
  start: () => void;
  stop: () => void;
  /** Pull now, then look for work: another device just pushed. */
  wake: () => void;
  /**
   * Whether its own sync works, for the Setup check: the last error (null once one succeeds) and
   * when it last synced, or started when it never has.
   */
  syncHealth: () => Promise<ServerDeviceHealth>;
};

class MemorySecrets implements SecretStore {
  private readonly values = new Map<SecretName, string>();
  async get(name: SecretName) {
    return this.values.get(name) ?? null;
  }
  async set(name: SecretName, value: string) {
    this.values.set(name, value);
  }
  async delete(name: SecretName) {
    this.values.delete(name);
  }
}

const alwaysOnline: NetworkMonitor = { isOnline: () => true, subscribe: () => () => {} };

const BROKEN_SUFFIX = '.broken';

function removeDatabaseFiles(file: string) {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
}

/** Opens the copy's file, or sets an unreadable one aside (`.broken`) and starts a new one. */
function openFileOrSetAside(file: string): DeviceDatabase {
  try {
    return openFileSqlite(file);
  } catch (error) {
    // Only the error's name: the file holds entries (non-negotiable rule 11).
    log.warn('copy unreadable, set aside and pulled again', {
      error: (error as Error).name,
    });
    removeDatabaseFiles(file + BROKEN_SUFFIX);
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(file + suffix)) renameSync(file + suffix, file + BROKEN_SUFFIX + suffix);
    }
    return openFileSqlite(file);
  }
}

/**
 * The device's copy: in memory, or in its file. A file from another server, or from before the
 * hub's data was restored or moved in (a new data epoch), may hold rows the hub no longer has;
 * the engine would push them all back (ADR-0025), so it is started again instead.
 */
async function openCopy(deps: ServerDeviceDeps) {
  const options = {
    deviceId: serverDeviceIdOf(deps.serverId),
    ...(deps.wallClock ? { wallClock: deps.wallClock } : {}),
  };
  if (!deps.file) {
    const store = await openClientStore({ executor: createMemorySqliteExecutor(), ...options });
    return { store, database: null };
  }
  mkdirSync(dirname(deps.file), { recursive: true });
  let database = openFileOrSetAside(deps.file);
  let store = await openClientStore({ executor: database.executor, ...options });
  const keptServer = await store.sync.getState('server_id');
  const keptEpoch = await store.sync.getState('data_epoch');
  const stale =
    (!!keptServer && keptServer !== deps.serverId) ||
    (!!keptEpoch && !!deps.dataEpoch && keptEpoch !== deps.dataEpoch);
  if (stale) {
    log.info('hub data changed, copy started again');
    database.close();
    removeDatabaseFiles(deps.file);
    database = openFileSqlite(deps.file);
    store = await openClientStore({ executor: database.executor, ...options });
  }
  log.info('copy on disk', { kept: !stale && !!keptServer });
  return { store, database };
}

/**
 * The server's own device (ADR-0021): a copy of the entries, in memory or in its `file`, kept in
 * step through the server's own sync API, organizing the entries other devices left waiting with
 * exactly the code the apps use. Its results sync to every device like any other device's.
 */
export async function openServerDevice(deps: ServerDeviceDeps): Promise<ServerDevice> {
  const scheduler = deps.scheduler ?? new TimerScheduler();
  const { store, database } = await openCopy(deps);
  const secrets = new MemorySecrets();
  // Requests go through the whole of protocol 2 (ADR-0035), sealed, like any device's. Its key
  // is made on every start and held only in memory; the hub keeps the public half.
  const keyPair = newKeyPair();
  await registerServerDevice(
    { db: deps.db, clock: store.clock },
    { deviceId: store.deviceId, publicKey: keyPair.publicKey },
  );
  await saveConnection(store, secrets, {
    urls: [INTERNAL_URL],
    trustLocalNetwork: false,
    serverId: deps.serverId,
    hubPublicKey: encodeKey(deps.hubPublicKey),
    deviceSecretKey: keyPair.secretKey,
  });

  // A private entry may only go to a model on the user's own hardware.
  const includeLocalOnly = deps.models.every((model) => PROVIDER_ADAPTERS[model.provider].local);

  async function findClaimable(options: ClaimOptions) {
    const ids = await logsLeftWaiting(deps.db, {
      now: options.now,
      graceMinutes: deps.graceMinutes,
      maxAttempts: options.maxAttempts,
      limit: CANDIDATES,
      includeLocalOnly,
    });
    return store.queries.claimableLogsAmong(store.db, { ...options, ids });
  }

  const processor: PendingProcessor = createPendingProcessor({
    store,
    llm: deps.llm,
    network: alwaysOnline,
    scheduler,
    // Settings don't sync, so the server can't see the apps' choices.
    loadSettings: async () => ({
      models: [...deps.models],
      llmMayCreate: 'auto',
      learnFromCorrections: deps.learnFromCorrections ?? true,
    }),
    findClaimable,
    onChange: () => engine.schedule(),
  });
  const engine = createSyncEngine({
    store,
    fetch: deps.fetch,
    secrets,
    network: alwaysOnline,
    scheduler,
    device: { name: 'Server', platform: 'server', extractionMode: 'self' },
    onSynced: () => void processor.wake(),
  });

  let startedAt = store.clock.now();

  return {
    store,
    engine,
    processor,
    start() {
      startedAt = store.clock.now();
      engine.start();
      processor.start();
      log.info('started', { deviceId: store.deviceId, graceMinutes: deps.graceMinutes });
    },
    stop() {
      processor.stop();
      engine.stop();
      database?.close();
    },
    wake() {
      void engine.syncNow();
    },
    async syncHealth() {
      const { errorCode } = await loadSyncStatus(store);
      return { errorCode, okAt: (await store.sync.getState('last_pull_at')) || startedAt };
    },
  };
}
