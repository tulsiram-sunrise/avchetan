import type { PairingResponse } from '@avchetan/sync/protocol';
import {
  HEADERS,
  pairingCodeRequestSchema,
  pairRequestSchema,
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
import { readBody } from './read-body';

export function pairingRoutes({ db, clock, identity, hubKey, pairing, maxDevices }: AppDeps) {
  return new Hono<AppEnv>()
    .post('/pairing', async (c) => {
      const body: PairingResponse = {
        serverId: identity.serverId,
        urls: pairing?.urls() ?? [],
        recoveryRecipient: await loadRecoveryRecipient(db, identity.serverId),
      };
      return c.json(body);
    })
    .post('/pairing-codes', async (c) => {
      const { sealedRecoveryKey } = readBody(c, pairingCodeRequestSchema);
      return c.json(await createPairingCode({ db, clock }, c.get('deviceId'), sealedRecoveryKey));
    })
    .post('/recovery-recipient', async (c) => {
      const { recipient } = readBody(c, recoveryRecipientRequestSchema);
      return c.json({ recipient: await setRecoveryRecipient(db, identity.serverId, recipient) });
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
      return c.json(paired);
    });
}
