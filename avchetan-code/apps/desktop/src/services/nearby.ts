import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import {
  AppError,
  type Cancel,
  createLogger,
  type HttpFetch,
  type Scheduler,
  type SecretStore,
  toAppError,
} from '@avchetan/shared';
import { hubBroadcasts, loadServerUrls } from '@avchetan/sync';
import { z } from 'zod';
import type { Hub } from '../native/hub';
import type { Nearby } from '../native/nearby';
import { syncsWithOwnHub } from './hub';

const log = createLogger('nearby');

/** **Let my phone find this PC over Bluetooth** (docs/product/screen-time-goals.md §4). */
const NEARBY_SETTING = defineSetting('hub.nearby', z.boolean(), false);

export type NearbyDeps = {
  store: ClientStore;
  secrets: SecretStore;
  fetch: HttpFetch;
  hub: Pick<Hub, 'status'>;
  nearby: Pick<Nearby, 'show' | 'stop'>;
};

export const loadNearby = (store: ClientStore) => NEARBY_SETTING.load(store.db);

export async function saveNearby(
  { store, nearby }: Pick<NearbyDeps, 'store' | 'nearby'>,
  on: boolean,
): Promise<void> {
  await store.write((tx) => NEARBY_SETTING.save(tx, on, store.clock.now()));
  if (!on) await nearby.stop();
}

/** **Show this PC to my phone**: broadcasts where the hub is, for 5 minutes. */
export async function showToPhone(deps: NearbyDeps): Promise<void> {
  const { addresses, payloads } = await hubBroadcasts(deps);
  if (addresses.length === 0) {
    throw new AppError('no_local_address', 'This PC isn’t on a local network');
  }
  await deps.nearby.show(payloads);
}

/** The hub can take a minute or two to start; look this often, this many times. */
export const NEARBY_RETRY_MS = 10_000;
const NEARBY_TRIES = 18;
/** Windows says several times that the network changed while it connects. */
export const NEARBY_SETTLE_MS = 5_000;

/**
 * Run by the dock while the switch is on: shows this PC once its hub runs after a start, and
 * again when it gets an address it wasn't last shown with. Never a permanent broadcast.
 */
export function startNearby(deps: NearbyDeps, scheduler: Pick<Scheduler, 'after'>) {
  let shown = '';
  let waiting: Cancel | null = null;
  let running = false;

  /** False when the hub isn't ready yet, so it is worth another look. */
  async function showIfNew(): Promise<boolean> {
    if (!(await loadNearby(deps.store))) return true;
    const [status, urls] = await Promise.all([deps.hub.status(), loadServerUrls(deps.store)]);
    if (!status.config.enabled || !syncsWithOwnHub(status, urls)) return true;
    if (status.phase !== 'running') return false;
    const { addresses, payloads } = await hubBroadcasts(deps);
    const now = addresses.join(' ');
    if (addresses.length === 0 || now === shown) return true;
    await deps.nearby.show(payloads);
    shown = now;
    return true;
  }

  function look(afterMs: number, tries: number) {
    waiting?.();
    waiting = scheduler.after(afterMs, () => void attempt(tries));
  }

  async function attempt(tries: number): Promise<void> {
    waiting = null;
    // One at a time: what changed meanwhile is looked at next.
    if (running) return look(NEARBY_SETTLE_MS, tries);
    running = true;
    let done = true;
    try {
      done = await showIfNew();
    } catch (error) {
      const { code } = toAppError(error);
      // Bluetooth off or missing isn't waited for; the hub not answering yet is.
      done = code.startsWith('bluetooth_');
      log.warn('could not show this PC to phones', { code });
    } finally {
      running = false;
    }
    if (!done && tries > 1 && !waiting) look(NEARBY_RETRY_MS, tries - 1);
  }

  void attempt(NEARBY_TRIES);
  return {
    networkChanged: () => look(NEARBY_SETTLE_MS, NEARBY_TRIES),
    stop: () => waiting?.(),
  };
}
