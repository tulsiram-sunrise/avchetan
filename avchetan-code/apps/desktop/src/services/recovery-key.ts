import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type Cancel,
  createLogger,
  type HttpFetch,
  type Scheduler,
  type SecretStore,
  toAppError,
} from '@avchetan/shared';
import {
  checkRecoveryKeyWithHub,
  ensureRecoveryKey,
  isPaired,
  loadRecoveryState,
  loadServerUrls,
  newRecoveryKey,
  type RecoveryState,
} from '@avchetan/sync';
import type { Hub } from '../native/hub';
import { isSetupDone, setupMode } from './first-run';

const log = createLogger('recovery-key');

/** A hub this PC runs can take a minute or more to start; until it answers, look again this often. */
export const RECOVERY_RETRY_MS = 30_000;

export type RecoveryKeyDeps = {
  store: ClientStore;
  secrets: SecretStore;
  fetch: HttpFetch;
  hub: Pick<Hub, 'status'>;
};

/** `settled` is false when the hub couldn't be asked, so it is asked again later. */
async function settle(deps: RecoveryKeyDeps): Promise<{ state: RecoveryState; settled: boolean }> {
  const { store, secrets } = deps;
  if (await isPaired(store, secrets)) {
    try {
      return {
        state: await checkRecoveryKeyWithHub({ store, secrets, fetch: deps.fetch }),
        settled: true,
      };
    } catch (error) {
      log.warn('could not check the recovery key with the hub', { code: toAppError(error).code });
      return { state: await loadRecoveryState({ store, secrets }), settled: false };
    }
  }
  const [done, mode, urls, hub] = await Promise.all([
    isSetupDone(store),
    setupMode(store),
    loadServerUrls(store),
    deps.hub.status(),
  ]);
  const onItsOwn = done && mode !== 'connect' && urls.length === 0 && !hub.config.enabled;
  if (onItsOwn) await ensureRecoveryKey({ store, secrets }, () => newRecoveryKey());
  return { state: await loadRecoveryState({ store, secrets }), settled: true };
}

/**
 * Makes this PC's recovery key ready (ADR-0036). A paired PC makes its key agree with its hub's;
 * a PC on its own makes the key once. A PC still in the setup wizard, or waiting to pair with a
 * hub (a server address saved, the hub turned on), makes none: pairing gives it the hub's.
 */
export async function prepareRecoveryKey(deps: RecoveryKeyDeps): Promise<RecoveryState> {
  return (await settle(deps)).state;
}

/**
 * The dock's start: prepares the key now, and again every 30 s while the hub can't be asked
 * (found 2026-12-04: the hub this PC runs was still starting at the first try, so no key was
 * made until the next start). `onState` hears each answer.
 */
export function startRecoveryKey(
  deps: RecoveryKeyDeps,
  scheduler: Pick<Scheduler, 'every'>,
  onState: (state: RecoveryState) => void,
): Cancel {
  let finished = false;
  let running = false;
  const attempt = async () => {
    if (finished || running) return;
    running = true;
    try {
      const { state, settled } = await settle(deps);
      if (settled) stop();
      onState(state);
    } catch (error) {
      log.warn('could not prepare the recovery key', { code: toAppError(error).code });
    } finally {
      running = false;
    }
  };
  const retry = scheduler.every(RECOVERY_RETRY_MS, () => void attempt());
  const stop = () => {
    finished = true;
    retry();
  };
  void attempt();
  return stop;
}
