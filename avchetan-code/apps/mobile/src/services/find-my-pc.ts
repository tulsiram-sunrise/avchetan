import type { ClientStore } from '@avchetan/db/sqlite';
import { AppError, createLogger, type HttpFetch, type SecretStore } from '@avchetan/shared';
import { findHubNearby, NEARBY_COMPANY_ID, type NearbyFind } from '@avchetan/sync';

/**
 * **Find my PC nearby** (docs/product/screen-time-goals.md §4): listens once over Bluetooth for
 * the PC with this phone's hub, for networks where nothing else finds it.
 */

const log = createLogger('find-my-pc');

export const LISTEN_MS = 10_000;

/** What the search needs of Android, so it can be tested without a phone. */
export type NearbyRadio = {
  isOn(): boolean;
  /** Asks for *Nearby devices* when it isn't allowed yet. */
  allow(): Promise<boolean>;
  listen(
    company: number,
    prefixes: readonly Uint8Array[],
    timeoutMs: number,
  ): Promise<Uint8Array[]>;
};

export async function findMyPc(deps: {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
  radio: NearbyRadio;
}): Promise<NearbyFind> {
  const { radio, ...hub } = deps;
  if (!(await radio.allow())) {
    throw new AppError('nearby_not_allowed', 'Avchetan may not look for nearby devices');
  }
  if (!radio.isOn()) throw new AppError('phone_bluetooth_off', 'Bluetooth is off on this phone');
  const result = await findHubNearby(hub, async (prefixes) => {
    try {
      return await radio.listen(NEARBY_COMPANY_ID, prefixes, LISTEN_MS);
    } catch (error) {
      throw new AppError('nearby_search_failed', 'The Bluetooth search failed', { cause: error });
    }
  });
  log.info('looked for the hub over Bluetooth', { result: result.state });
  return result;
}

/** What to say after a search; `help` is the guide's section for it. */
export function findText(result: NearbyFind): { text: string; help: string | null } {
  switch (result.state) {
    case 'found':
      return { text: 'Found your PC. Syncing…', help: null };
    case 'nothing':
      return {
        text: 'No PC found. On the PC, click Show this PC to my phone (Settings → Hub & sync), then try again.',
        help: 'nearby_nothing_found',
      };
    case 'untrusted':
      return {
        text: `Found your PC at ${result.url}. To use it, type it as an address on the Sync screen, turn on Trust this home network and save.`,
        help: 'untrusted_local_network',
      };
    case 'unreachable':
      return {
        text: 'Found your PC, but this network doesn’t let your phone reach it. Use the same Wi-Fi or a hotspot, or Tailscale.',
        help: 'nearby_unreachable',
      };
  }
}
