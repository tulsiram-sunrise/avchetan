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
import { isSetupDone, setupMode } from './first-run';

const log = createLogger('recovery-key');

export type RecoveryKeyDeps = { store: ClientStore; secrets: SecretStore; fetch: HttpFetch };

/**
 * At start and after setup (ADR-0036). A paired phone makes its key agree with its hub's; a
 * phone on its own makes the key once. A phone in the wizard, or waiting to pair (Connect, or
 * a hub address from v0.5), makes none: pairing gives it the hub's.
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
  const [done, mode, urls] = await Promise.all([
    isSetupDone(store),
    setupMode(store),
    loadServerUrls(store),
  ]);
  if (done && mode !== 'connect' && urls.length === 0) {
    await ensureRecoveryKey({ store, secrets }, () => newRecoveryKey());
  }
  return loadRecoveryState({ store, secrets });
}
