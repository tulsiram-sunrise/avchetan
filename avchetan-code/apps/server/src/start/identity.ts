import { resolve } from 'node:path';
import { createLogger } from '@avchetan/shared';
import { encodeKey } from '@avchetan/sync/protocol';
import { loadServerIdentity } from '../auth';
import type { ServerDb } from '../db/client';
import type { ServerEnv } from '../env';
import { loadHubKey, recordHubPublicKey } from '../hub-key';
import { saveGeneratedToken } from '../token-file';

const log = createLogger('server');

/** The server's ID, data epoch and token, and the hub key devices check it by (ADR-0035). */
export async function loadIdentityAndKey(env: ServerEnv, db: ServerDb) {
  const identity = await loadServerIdentity(db, env.SYNC_TOKEN, {
    resetDataEpoch: env.RESET_DATA_EPOCH,
  });
  if (env.RESET_DATA_EPOCH) log.info('data epoch replaced', { reason: 'requested' });
  if (identity.generatedToken) {
    // Never printed: container logs are kept and shared. The file's path isn't secret.
    const path = await saveGeneratedToken(env.SYNC_TOKEN_FILE, identity.generatedToken);
    log.info('sync token made', { file: path });
  }
  const hubKey = await loadHubKey({
    configured: env.HUB_SECRET_KEY,
    file: env.HUB_SECRET_KEY_FILE,
  });
  const hubKeyState = await recordHubPublicKey(db, identity.serverId, hubKey.publicKey);
  if (hubKey.source === 'made') {
    // Like the token: never printed, and the file's path isn't secret.
    log.info('hub key made', { file: resolve(env.HUB_SECRET_KEY_FILE) });
  }
  // Public: the setup guides have the person copy it from here to pair the first PC.
  log.info('hub public key', { key: encodeKey(hubKey.publicKey) });
  if (hubKeyState === 'changed') {
    // Devices paired before hold the old public key and can't reach this hub until paired again.
    log.warn('hub key changed', { source: hubKey.source });
  }
  return { identity, hubKey };
}
