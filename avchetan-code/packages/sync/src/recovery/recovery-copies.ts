import type { ClientStore } from '@avchetan/db/sqlite';
import {
  AppError,
  createLogger,
  type HttpFetch,
  type SecretStore,
  SyncError,
} from '@avchetan/shared';
import type { ApiClient } from '../api-client';
import { loadCredentials } from '../config';
import { connectHub } from '../find-server';
import {
  type DeviceCredentials,
  decodeKey,
  openRecoveryCopy,
  publicKeyOf,
  sealRecoveryCopy,
} from '../protocol';
import {
  newRecoveryKey,
  type RecoveryKey,
  recoveryKeyBytes,
  recoveryRecipientOf,
} from './recovery-key';
import { keepNewRecoveryKey, loadRecoveryKey, noteRecoveryKeyMaking } from './recovery-store';

const log = createLogger('recovery-key');

/**
 * A new recovery key through the hub (ADR-0037): the PC that makes it seals a copy to every
 * paired device's own key; each device opens its copy with its private key, which the hub never
 * holds.
 */

/**
 * This device's copy of the hub's key, opened; null when the hub has none for it, or when the
 * copy wasn't made by a device holding `held`, this device's key (the hub can't make one).
 */
export async function takeOwnCopy(
  api: Pick<ApiClient, 'recoveryCopy'>,
  credentials: DeviceCredentials,
  recipient: string,
  held: RecoveryKey,
): Promise<Uint8Array | null> {
  const answer = await api.recoveryCopy();
  // Another key was made since this device last asked: its copy is for that one.
  if (!answer.copy || answer.recipient !== recipient) return null;
  return openRecoveryCopy(
    answer.copy,
    credentials.secretKey,
    publicKeyOf(credentials.secretKey),
    { serverId: credentials.serverId, deviceId: credentials.deviceId, recipient },
    recoveryKeyBytes(held),
  );
}

type NewKeyDeps = { store: ClientStore; fetch: HttpFetch; secrets: SecretStore };

/**
 * Makes a new recovery key on this paired PC and gives it to every device through the hub. The
 * hub refuses the copies if a device paired or was removed after it listed them; that is tried
 * once more with a fresh list. This PC keeps the key, the old one moving to the older keys, and
 * shows it once. If it stops before keeping it, it takes its own copy at the next start.
 */
export async function makeNewRecoveryKey(
  deps: NewKeyDeps,
  make: () => RecoveryKey = () => newRecoveryKey(),
): Promise<RecoveryKey> {
  const credentials = await loadCredentials(deps.store, deps.secrets);
  if (!credentials) {
    throw new SyncError('not_configured', 'Set up Sync first, so this device can reach your hub');
  }
  // The copies prove they come from a device holding the current key (recovery-copy.ts).
  const old = await loadRecoveryKey(deps.secrets);
  if (!old) {
    throw new SyncError(
      'recovery_key_not_held',
      'This PC doesn’t hold your recovery key yet. Enter it under Settings → Your data first',
    );
  }
  const oldSecret = recoveryKeyBytes(old);
  const api = await connectHub(deps);
  const key = make();
  const recipient = recoveryRecipientOf(key);
  const secret = recoveryKeyBytes(key);
  await noteRecoveryKeyMaking(deps, recipient);
  for (let attempt = 1; ; attempt++) {
    const { devices } = await api.recoveryKeyDevices();
    const copies = devices.map(({ deviceId, publicKey }) => {
      const devicePublic = decodeKey(publicKey);
      if (!devicePublic) throw new SyncError('bad_response', 'The hub sent a damaged device key');
      return {
        deviceId,
        copy: sealRecoveryCopy(
          secret,
          devicePublic,
          { serverId: credentials.serverId, deviceId, recipient },
          oldSecret,
        ),
      };
    });
    try {
      await api.newRecoveryKey({ recipient, copies });
      break;
    } catch (error) {
      const changed = error instanceof AppError && error.code === 'recovery_key_devices_changed';
      if (!changed || attempt >= 2) throw error;
    }
  }
  await keepNewRecoveryKey(deps, key, recipient);
  // This PC kept the key, so its own copy can go; if this fails, the copy waits harmlessly.
  await api.recoveryCopyTaken(recipient).catch((error: unknown) => {
    log.warn('own recovery key copy not confirmed', { code: (error as { code?: string }).code });
  });
  return key;
}
