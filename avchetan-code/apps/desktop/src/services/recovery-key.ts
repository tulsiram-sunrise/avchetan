import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger, type HttpFetch, type SecretStore, toAppError } from '@avchetan/shared';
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

export type RecoveryKeyDeps = {
  store: ClientStore;
  secrets: SecretStore;
  fetch: HttpFetch;
  hub: Pick<Hub, 'status'>;
};

/**
 * Run by the dock at start (ADR-0036). A paired PC makes its key agree with its hub's; a PC on
 * its own makes the key once. A PC still in the setup wizard, or waiting to pair with a hub (a
 * server address saved, the hub turned on), makes none: pairing gives it the hub's.
 */
export async function prepareRecoveryKey(deps: RecoveryKeyDeps): Promise<RecoveryState> {
  const { store, secrets } = deps;
  if (await isPaired(store, secrets)) {
    try {
      return await checkRecoveryKeyWithHub({ store, secrets, fetch: deps.fetch });
    } catch (error) {
      // An unreachable hub: the next start checks again.
      log.warn('could not check the recovery key with the hub', { code: toAppError(error).code });
      return loadRecoveryState({ store, secrets });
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
  return loadRecoveryState({ store, secrets });
}
