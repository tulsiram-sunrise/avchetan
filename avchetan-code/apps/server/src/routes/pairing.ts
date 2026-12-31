import type { PairingResponse } from '@avchetan/sync/protocol';
import {
  HEADERS,
  newRecoveryKeyRequestSchema,
  pairingCodeRequestSchema,
  pairRequestSchema,
  recoveryCopyTakenRequestSchema,
  recoveryRecipientRequestSchema,
} from '@avchetan/sync/protocol';
import { Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app';
import {
  createPairingCode,
  loadRecoveryRecipient,
  pairDevice,
  setRecoveryRecipient,
} from '../device-keys';
import {
  deleteRecoveryCopy,
  listRecoveryKeyDevices,
  loadRecoveryCopy,
  replaceRecoveryKey,
} from '../recovery-key';
import { readBody } from './read-body';

export function pairingRoutes({
  db,
  clock,
  identity,
  hubKey,
  pairing,
  maxDevices,
  ...deps
}: AppDeps) {
  return (
    new Hono<AppEnv>()
      .post('/pairing', async (c) => {
        const body: PairingResponse = {
          serverId: identity.serverId,
          urls: pairing?.urls() ?? [],
          recoveryRecipient: await loadRecoveryRecipient(db, identity.serverId),
          dataEpoch: identity.dataEpoch,
        };
        return c.json(body);
      })
      .post('/pairing-codes', async (c) => {
        const { sealedRecoveryKey } = readBody(c, pairingCodeRequestSchema);
        return c.json(await createPairingCode({ db, clock }, c.get('deviceId'), sealedRecoveryKey));
      })
      .post('/recovery-recipient', async (c) => {
        const { recipient } = readBody(c, recoveryRecipientRequestSchema);
        const set = await setRecoveryRecipient(db, identity.serverId, recipient);
        await deps.onRecoveryKey?.(set);
        await deps.onAccessChanged?.();
        return c.json({ recipient: set });
      })
      // A new recovery key (ADR-0037): a paired PC lists who needs a copy, then sends the copies;
      // each device takes its own when it next settles with the hub.
      .post('/recovery-key/devices', async (c) =>
        c.json(await listRecoveryKeyDevices(db, c.get('deviceId'))),
      )
      .post('/recovery-key', async (c) => {
        const request = readBody(c, newRecoveryKeyRequestSchema);
        const at = { db, serverId: identity.serverId, now: clock.now() };
        const replaced = await replaceRecoveryKey(at, c.get('deviceId'), request);
        await deps.onRecoveryKey?.(replaced.recipient);
        await deps.onAccessChanged?.();
        return c.json(replaced);
      })
      .post('/recovery-key/copy', async (c) =>
        c.json(await loadRecoveryCopy(db, identity.serverId, c.get('deviceId'))),
      )
      .post('/recovery-key/copy/taken', async (c) => {
        const { recipient } = readBody(c, recoveryCopyTakenRequestSchema);
        return c.json({ deleted: await deleteRecoveryCopy(db, c.get('deviceId'), recipient) });
      })
      .post('/pair', async (c) => {
        // Sealed with this key (sealed.ts), so the device holds its private half.
        const publicKey = c.req.header(HEADERS.deviceKey) ?? '';
        const { credential, ...device } = readBody(c, pairRequestSchema);
        const paired = await pairDevice(
          {
            db,
            clock,
            serverId: identity.serverId,
            hubSecretKey: hubKey.secretKey,
            setupSecretHash: identity.tokenHash,
            ...(maxDevices !== undefined ? { maxDevices } : {}),
          },
          { credential, deviceId: c.get('deviceId'), publicKey, ...device },
        );
        await deps.onAccessChanged?.();
        return c.json(paired);
      })
  );
}
