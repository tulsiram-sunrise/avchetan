import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type Cancel,
  createLogger,
  type HttpFetch,
  type Scheduler,
  type SecretStore,
  SyncError,
  toAppError,
} from '@avchetan/shared';
import {
  checkRecoveryKeyWithHub,
  ensureRecoveryKey,
  isPaired,
  keepNewRecoveryKey,
  loadRecoveryKey,
  loadRecoveryState,
  loadServerUrls,
  makeNewRecoveryKey,
  newRecoveryKey,
  type RecoveryKey,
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

/** Set up to work without a hub: no server address saved and no hub on this PC. */
async function onItsOwn(deps: RecoveryKeyDeps): Promise<boolean> {
  const [done, mode, urls, hub] = await Promise.all([
    isSetupDone(deps.store),
    setupMode(deps.store),
    loadServerUrls(deps.store),
    deps.hub.status(),
  ]);
  return done && mode !== 'connect' && urls.length === 0 && !hub.config.enabled;
}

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
  if (await onItsOwn(deps)) await ensureRecoveryKey({ store, secrets }, () => newRecoveryKey());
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

/**
 * How this PC can make a new recovery key (ADR-0037): through its hub when paired, which gives it
 * to every other device; with no hub, where there is nobody else to give it to. `null` on a PC
 * that holds no key yet or waits to pair: it has no key to replace.
 */
export type NewKeyWay = 'hub' | 'alone' | null;

export async function newKeyWay(deps: RecoveryKeyDeps): Promise<NewKeyWay> {
  if (await isPaired(deps.store, deps.secrets)) return 'hub';
  if ((await loadRecoveryKey(deps.secrets)) && (await onItsOwn(deps))) return 'alone';
  return null;
}

/**
 * **Make a new recovery key** in Your data, or after **Remove** (answers spec §1): the new key
 * becomes this PC's and is shown once; the old one is kept only to open older backups. A paired
 * PC gives it to every other device through the hub first, so nothing changes if the hub refuses.
 */
export async function makeNewKeyOnThisPc(
  deps: RecoveryKeyDeps,
  make: () => RecoveryKey = () => newRecoveryKey(),
): Promise<void> {
  const way = await newKeyWay(deps);
  if (way === 'hub') {
    await makeNewRecoveryKey(deps, make);
  } else if (way === 'alone') {
    await keepNewRecoveryKey(deps, make(), null);
  } else {
    throw new SyncError(
      'recovery_key_not_allowed',
      'Only a PC paired with your hub, or one on its own, can make a new recovery key',
    );
  }
}
