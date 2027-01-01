import {
  loadSlotModel,
  MODEL_PRESETS,
  type ModelPreset,
  saveAnalysisMode,
  saveExtractionMode,
} from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import {
  AppError,
  createLogger,
  type HttpFetch,
  type SecretName,
  type SecretStore,
  SyncError,
} from '@avchetan/shared';
import {
  fetchHealth,
  isPaired,
  loadServerUrls,
  loadSyncStatus,
  pairWithOwnHub,
  saveServerUrls,
} from '@avchetan/sync';
import type { Hub, HubConfig, HubStatus } from '../native/hub';
import { thisPc } from './sync';

const log = createLogger('hub');

/**
 * The setup secret of the hub this app runs (protocol 1's sync token), read by Rust and handed
 * to the hub process (src-tauri/src/commands/hub/). Only this PC pairs with it (security spec
 * §2); phones pair with a code.
 */
export const HUB_TOKEN_SECRET: SecretName = 'hub:server:token';
export const DEFAULT_HUB_PORT = 8787;

export const hubUrl = (port: number) => `http://127.0.0.1:${port}`;

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function hubModels(preset: ModelPreset): Omit<HubConfig, 'enabled' | 'port'> {
  const slot = (model: string | undefined) => (model ? { provider: preset.provider, model } : null);
  return {
    extraction: slot(preset.extractionModel),
    analysis: slot(preset.analysisModel),
    embedding: slot(preset.embeddingModel),
  };
}

/** The set of models this hub is set up with, or undefined when it is none of them. */
export function presetOf(config: HubConfig): ModelPreset | undefined {
  const same = (a: HubConfig['extraction'], b: HubConfig['extraction']) =>
    a?.provider === b?.provider && a?.model === b?.model;
  return MODEL_PRESETS.find((preset) => {
    const models = hubModels(preset);
    return (
      same(models.extraction, config.extraction) &&
      same(models.analysis, config.analysis) &&
      same(models.embedding, config.embedding)
    );
  });
}

export type HubDeps = {
  hub: Hub;
  secrets: SecretStore;
  store: ClientStore;
  fetch: HttpFetch;
  /** Waits between looks at a hub that is still starting; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
};

/** A hub's first start on PGlite can take more than 25 s on a slow disk. */
const START_WAIT_MS = 120_000;
const LOOK_EVERY_MS = 500;

/** Waits until the hub on this PC answers its health check. */
async function waitForOwnHub({ hub, fetch, sleep }: HubDeps, url: string): Promise<void> {
  const wait = sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let waited = 0; waited < START_WAIT_MS; ) {
    try {
      await fetchHealth(fetch, url);
      return;
    } catch {
      const { phase, error, data } = await hub.status();
      if (phase === 'failed') throw new AppError(error ?? 'hub_crashed', 'The hub did not start');
      // Encrypting a long history moved in takes as long as it takes.
      if (data?.kind !== 'encrypting') waited += LOOK_EVERY_MS;
      await wait(LOOK_EVERY_MS);
    }
  }
  throw new SyncError('server_unreachable', 'The hub on this PC did not start');
}

/**
 * Gives the hub a new setup secret, starts it with it, and pairs this PC with it (security spec
 * §2). New every time, so the token a v0.5 pairing code showed can't pair anything.
 */
async function pairWithNewSecret(deps: HubDeps, config: HubConfig): Promise<HubStatus> {
  const secret = newToken();
  await deps.secrets.set(HUB_TOKEN_SECRET, secret);
  const status = await deps.hub.configure(config);
  const url = hubUrl(config.port);
  await waitForOwnHub(deps, url);
  const device = () => thisPc(deps.store);
  await pairWithOwnHub(
    { store: deps.store, fetch: deps.fetch, secrets: deps.secrets, device },
    { url, secret },
  );
  return status;
}

/** The data folder of a hub used before; the key it was used with, when it is encrypted. */
export type HubImport = { folder: string; recoveryKey: string };

/**
 * Turns on the hub inside this app and pairs this PC with it. Phones paired with a hub whose data
 * is moved in pair again: the hub's key stays on the PC that made it.
 */
export async function turnOnHub(
  deps: HubDeps,
  options: { preset: ModelPreset; importFrom?: HubImport; port?: number },
): Promise<HubStatus> {
  const { hub, store } = deps;
  if (options.importFrom) {
    const { folder, recoveryKey } = options.importFrom;
    await hub.importData(folder, recoveryKey.trim() || null);
  }
  // A port chosen before (Port, Use another port) is kept.
  const port = options.port ?? (await hub.status()).config.port ?? DEFAULT_HUB_PORT;
  const status = await pairWithNewSecret(deps, {
    enabled: true,
    port,
    ...hubModels(options.preset),
  });
  await letOwnHubDoAi(store);
  return status;
}

/**
 * A PC that synced with its own hub before v0.6.0 has no key for it, and one another PC removed
 * from the hub (security spec §5) has a key the hub refuses: this PC runs the hub, so pair it now,
 * with a new setup secret. Run by the dock at start; true when it paired.
 */
export async function pairOwnHubIfNeeded(deps: HubDeps): Promise<boolean> {
  const [status, urls] = await Promise.all([deps.hub.status(), loadServerUrls(deps.store)]);
  if (!syncsWithOwnHub(status, urls)) return false;
  const removed = (await loadSyncStatus(deps.store)).errorCode === 'device_removed';
  if (!removed && (await isPaired(deps.store, deps.secrets))) return false;
  log.info('pairing this PC with its own hub');
  await pairWithNewSecret(deps, status.config);
  return true;
}

/**
 * A PC with no model of its own lets the hub it runs organize its entries and answer its
 * questions, as a phone set to "My hub" does; otherwise its entries would never be organized.
 * A model the user chose for this PC is kept.
 */
async function letOwnHubDoAi(store: ClientStore): Promise<void> {
  if (!(await loadSlotModel(store, 'extraction'))) await saveExtractionMode(store, 'delegate');
  if (!(await loadSlotModel(store, 'analysis')) && !(await loadSlotModel(store, 'extraction'))) {
    await saveAnalysisMode(store, 'hub');
  }
}

/** This PC syncs with the hub it runs itself, and with nothing else. */
export function syncsWithOwnHub(status: HubStatus, urls: readonly string[]): boolean {
  return status.phase !== 'off' && urls.length === 1 && urls[0] === hubUrl(status.config.port);
}

/**
 * Moves the hub to another port (feature audit bug 7) and restarts it if it is on. This PC's
 * own connection follows; phones keep the old address until they scan the code again.
 */
export async function changeHubPort(
  { hub, store }: Pick<HubDeps, 'hub' | 'store'>,
  port: number,
): Promise<HubStatus> {
  if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
    throw new AppError('invalid_port', 'Choose a port from 1024 to 65535');
  }
  const before = await hub.status();
  const urls = await loadServerUrls(store);
  const status = await hub.configure({ ...before.config, port });
  // The same hub with the same key, so this PC stays paired.
  if (urls.length === 1 && urls[0] === hubUrl(before.config.port)) {
    await saveServerUrls(store, [hubUrl(port)], false);
  }
  return status;
}

/** Stops the hub and keeps it off. This PC's sync still points at it, so sync waits. */
export async function turnOffHub(hub: Hub): Promise<HubStatus> {
  const { config } = await hub.status();
  return hub.configure({ ...config, enabled: false });
}

/** The models the hub needs Ollama to have. */
export function hubOllamaModels(config: Omit<HubConfig, 'enabled' | 'port'>): string[] {
  return [config.extraction, config.analysis, config.embedding].flatMap((slot) =>
    slot?.provider === 'ollama' ? [slot.model] : [],
  );
}
