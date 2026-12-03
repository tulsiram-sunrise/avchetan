import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type CheckRow,
  createLogger,
  errorMessage,
  formatAgo,
  formatMinutes,
  type HttpFetch,
  type ModelCheck,
  type SecretStore,
  toAppError,
} from '@avchetan/shared';
import { createApiClient, fetchHealth } from './api-client';
import { loadCredentials, loadServerUrls } from './config';
import { findServer, loadLearned, usableLearned } from './find-server';
import type { DeviceCredentials, StatusResponse } from './protocol';
import { loadSyncStatus } from './status';

const log = createLogger('setup-check');

/** Well inside the server's limit (MAX_CLOCK_SKEW_MS), leaving room for the request's own time. */
export const CLOCK_WARNING_MS = 2 * 60_000;

export type ConnectionCheckDeps = {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
  /** The wall clock, not the store's monotonic one, which hides a clock set back. */
  nowMs?: () => number;
  /** Hubs announcing themselves on this network, looked for as sync does (engine.ts). */
  discover?: () => Promise<string[]>;
};

export type ConnectionCheck =
  | { configured: false }
  | {
      configured: true;
      addresses: { url: string; reachable: boolean }[];
      /**
       * Where the hub answered when no saved address did: an address it reported or announced,
       * as sync finds it after the PC's address changed. `null` when a saved address answered.
       */
      foundAt: string | null;
      /**
       * Whether the hub knows this device's key; `missing` when this device has none (a v0.5
       * device must pair again). `null` when no address answered, so it couldn't be tried.
       */
      key: 'accepted' | 'refused' | 'removed' | 'missing' | null;
      /** Server time minus this device's time, measured at the middle of the request. */
      clockOffsetMs: number | null;
      server: StatusResponse | null;
      /** The server sent something this check didn't expect. */
      error: string | null;
      lastSyncedAt: string | null;
      /** Changes the server keeps refusing (status.ts). */
      stuck: number;
    };

/** Tries every saved address, this device's key, and the clock, as the Setup check shows them. */
export async function checkConnection(deps: ConnectionCheckDeps): Promise<ConnectionCheck> {
  const { store, fetch } = deps;
  const nowMs = deps.nowMs ?? Date.now;
  const urls = await loadServerUrls(store);
  if (urls.length === 0) return { configured: false };

  const credentials = await loadCredentials(store, deps.secrets);
  const addresses = await Promise.all(
    urls.map(async (url) => {
      try {
        await fetchHealth(fetch, url);
        return { url, reachable: true };
      } catch {
        return { url, reachable: false };
      }
    }),
  );
  const [status, lastSyncedAt] = await Promise.all([
    loadSyncStatus(store),
    store.sync.getState('last_pull_at'),
  ]);
  const result = {
    configured: true as const,
    addresses,
    foundAt: null as string | null,
    key: null as 'accepted' | 'refused' | 'removed' | 'missing' | null,
    clockOffsetMs: null as number | null,
    server: null as StatusResponse | null,
    error: null as string | null,
    lastSyncedAt: lastSyncedAt || null,
    stuck: status.stuck,
  };
  let baseUrl = addresses.find((a) => a.reachable)?.url;
  if (!credentials) return { ...result, key: 'missing' };
  if (!baseUrl) {
    result.foundAt = await findMovedHub(deps, urls, credentials);
    if (!result.foundAt) return result;
    baseUrl = result.foundAt;
  }

  const api = createApiClient({ fetch, baseUrl, credentials, now: () => store.clock.now() });
  const sentAt = nowMs();
  try {
    const server = await api.status();
    const receivedAt = nowMs();
    const offset = Date.parse(server.serverTime) - (sentAt + receivedAt) / 2;
    return { ...result, key: 'accepted', server, clockOffsetMs: Math.round(offset) };
  } catch (error) {
    const code = toAppError(error).code;
    if (code === 'unauthorized') return { ...result, key: 'refused' };
    if (code === 'device_removed') return { ...result, key: 'removed' };
    return { ...result, error: code };
  }
}

/**
 * The hub at an address it reported or announced, in the order sync tries them (engine.ts). The
 * address must prove it holds the hub's key before anything is sent there (ADR-0035).
 */
async function findMovedHub(
  deps: ConnectionCheckDeps,
  saved: readonly string[],
  credentials: DeviceCredentials,
): Promise<string | null> {
  const { store, fetch } = deps;
  const tryAt = async (learned: string[]) => {
    if (learned.length === 0) return null;
    const found = await findServer({
      fetch,
      saved: [],
      learned,
      expected: credentials.serverId,
      hubPublicKey: credentials.hubPublicKey,
    });
    return found && typeof found !== 'string' ? found.baseUrl : null;
  };
  const found = await tryAt(usableLearned((await loadLearned(store))?.urls ?? [], saved));
  if (found || !deps.discover) return found;
  try {
    return await tryAt(usableLearned(await deps.discover(), saved));
  } catch (error) {
    log.debug('could not look for the hub on this network', { code: toAppError(error).code });
    return null;
  }
}

const JOB_NAME: Record<ModelCheck['job'], string> = {
  organizing: 'organizes entries',
  answers: 'answers questions',
  search: 'searches by meaning',
};

function hubModelRow(check: ModelCheck): CheckRow {
  const id = `hub-ai-${check.job}`;
  const what = `The hub ${JOB_NAME[check.job]} with ${check.model}`;
  switch (check.readiness) {
    case 'ready':
    case 'configured':
      return { id, state: 'ok', title: what };
    case 'ollama_not_running':
      return {
        id,
        state: 'problem',
        title: "Ollama isn't running on the hub's PC",
        detail: `${what}, so that waits until Ollama runs again. Open Ollama on that PC.`,
        helpCode: 'ollama_not_running',
      };
    case 'model_missing':
      return {
        id,
        state: 'problem',
        title: `The hub's PC hasn't downloaded ${check.model}`,
        detail:
          'Open Avchetan on that PC, then Settings → Hub & sync → Home Hub on this PC → Download them.',
        helpCode: 'model_missing',
      };
    case 'no_api_key':
      return {
        id,
        state: 'problem',
        title: `The hub has no API key for ${check.provider}`,
        detail: `${what}. Add the key where the server is set up.`,
        helpCode: 'llm_auth',
      };
  }
}

/** The hub's own models, as a phone can't ask Ollama on the PC itself. */
/** The hub's own device failing this long, by the hub's clock, is more than a passing hiccup. */
export const SERVER_DEVICE_FAILING_MS = 15 * 60_000;

/**
 * Whether the hub keeps up with organizing (its own device, ADR-0021): its sync failing for a
 * while, or entries waiting long past the grace period. Older hubs send neither.
 */
export function hubOrganizingRows(server: StatusResponse): CheckRow[] {
  const rows: CheckRow[] = [];
  const device = server.serverDevice;
  if (
    device?.errorCode &&
    Date.parse(server.serverTime) - Date.parse(device.okAt) > SERVER_DEVICE_FAILING_MS
  ) {
    rows.push({
      id: 'hub-device',
      state: 'problem',
      title: "Your hub can't organize entries: its own sync keeps failing",
      detail: `Code: ${device.errorCode}. Restart Avchetan on the PC that runs the hub.`,
      helpCode: 'hub_not_organizing',
    });
  }
  const waitingLong = server.logs.waitingLong ?? 0;
  if (waitingLong > 0) {
    rows.push({
      id: 'hub-waiting',
      state: 'problem',
      title: `${waitingLong} ${waitingLong === 1 ? 'entry has' : 'entries have'} waited over an hour for the hub to organize`,
      detail: "Check the hub's models above, then restart Avchetan on the PC that runs the hub.",
      helpCode: 'hub_not_organizing',
    });
  }
  return rows;
}

export function hubModelRows(checks: readonly ModelCheck[]): CheckRow[] {
  return checks.map(hubModelRow);
}

/** The rows for a connection check. `device` names this device in the text ("this phone"). */
export function connectionRows(
  check: ConnectionCheck,
  options: { device: string; nowMs?: number },
): CheckRow[] {
  const nowMs = options.nowMs ?? Date.now();
  if (!check.configured) {
    return [
      {
        id: 'connection',
        state: 'info',
        title: 'Not connected to a hub or server',
        detail: `Everything stays on ${options.device}. Connect one to sync your devices.`,
        action: 'sync_settings',
      },
    ];
  }

  const rows: CheckRow[] = [];
  const reached = check.addresses.filter((a) => a.reachable);
  if (reached.length === 0 && check.foundAt) {
    rows.push({ id: 'reachable', state: 'ok', title: `Reaches your hub at ${check.foundAt}` });
    rows.push({
      id: 'reachable-others',
      state: 'info',
      title: `The saved address doesn't answer: ${check.addresses.map((a) => a.url).join(', ')}`,
      detail:
        "The hub's PC has a new address on this network. Sync finds it on its own, so nothing needs fixing.",
    });
  } else if (reached.length === 0) {
    rows.push({
      id: 'reachable',
      state: 'problem',
      title: errorMessage('server_unreachable'),
      detail: `Tried ${check.addresses.map((a) => a.url).join(', ')}. For a hub: is the PC on with Avchetan open, and is ${options.device} on the same Wi-Fi or on Tailscale?`,
      helpCode: 'server_unreachable',
    });
  } else {
    rows.push({ id: 'reachable', state: 'ok', title: `Reaches ${reached[0]?.url}` });
    const others = check.addresses.filter((a) => !a.reachable);
    if (others.length > 0) {
      rows.push({
        id: 'reachable-others',
        state: 'info',
        title: `Not reachable right now: ${others.map((a) => a.url).join(', ')}`,
        detail: 'Normal for an address used only at home or only away from home.',
      });
    }
  }

  switch (check.key) {
    case 'accepted':
      rows.push({ id: 'key', state: 'ok', title: 'The server accepts this device' });
      break;
    case 'refused':
      rows.push({
        id: 'key',
        state: 'problem',
        title: errorMessage('unauthorized'),
        detail:
          'The hub no longer knows this device: it was removed, or the hub was set up again. Pair this device again.',
        helpCode: 'unauthorized',
        action: 'pair',
      });
      break;
    case 'removed':
      rows.push({
        id: 'key',
        state: 'problem',
        title: errorMessage('device_removed'),
        detail:
          'A PC paired with the hub removed this device. Its entries stay here and sync once it is paired again.',
        helpCode: 'device_removed',
        action: 'pair',
      });
      break;
    case 'missing':
      rows.push({
        id: 'key',
        state: 'problem',
        title: 'This device isn’t paired with the hub',
        detail:
          'Devices paired before v0.6.0 pair again once, with a new pairing code from a PC paired with the hub.',
        helpCode: 'pair_again',
        action: 'pair',
      });
      break;
    case null:
      break;
  }

  if (check.error) {
    rows.push({
      id: 'server-error',
      state: 'problem',
      title: 'The server answered with an error',
      detail: `Code: ${check.error}. Check that both devices run the same version of Avchetan.`,
      helpCode: 'server_unreachable',
    });
  }

  if (check.clockOffsetMs !== null) {
    rows.push(
      Math.abs(check.clockOffsetMs) > CLOCK_WARNING_MS
        ? {
            id: 'clock',
            state: 'problem',
            title: `This device's clock is ${formatMinutes(check.clockOffsetMs)} ${check.clockOffsetMs > 0 ? 'behind' : 'ahead of'} the server's`,
            detail: 'Turn on automatic date and time in the device settings.',
            helpCode: 'clock_skew',
            action: 'date_settings',
          }
        : { id: 'clock', state: 'ok', title: "This device's clock matches the server's" },
    );
  }

  if (check.stuck > 0) {
    rows.push({
      id: 'stuck',
      state: 'problem',
      title: `${check.stuck} changes keep failing to sync`,
      detail: 'Nothing is lost; they wait on this device.',
      helpCode: 'sync_issue',
    });
  }

  if (check.server) {
    if (check.server.logs.failed > 0) {
      rows.push({
        id: 'hub-failed',
        state: 'info',
        title: `${check.server.logs.failed} entries couldn't be organized`,
        detail: 'Open Review to see why for each one.',
      });
    }
    rows.push(...hubModelRows(check.server.ai ?? []));
    rows.push(...hubOrganizingRows(check.server));
  }

  if (check.lastSyncedAt) {
    rows.push({
      id: 'last-synced',
      state: 'info',
      title: `Last synced ${formatAgo(check.lastSyncedAt, nowMs)}`,
    });
  }
  return rows;
}

/** Error codes the Setup check can explain, so the apps link it beside them. */
const CONNECTION_ERROR_CODES: ReadonlySet<string> = new Set([
  'server_unreachable',
  'unauthorized',
  'clock_skew',
  'not_configured',
  'wrong_server',
  'server_error',
  'bad_response',
]);

export function isConnectionError(code: string): boolean {
  return CONNECTION_ERROR_CODES.has(code);
}
