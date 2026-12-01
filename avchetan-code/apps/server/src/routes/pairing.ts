import type { PairingResponse } from '@avchetan/sync/protocol';
import { HEADERS, pairRequestSchema } from '@avchetan/sync/protocol';
import { Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app';
import { createPairingCode, pairDevice } from '../device-keys';
import { readBody } from './read-body';

export function pairingRoutes({ db, clock, identity, hubKey, pairing, maxDevices }: AppDeps) {
  return new Hono<AppEnv>()
    .post('/pairing', (c) => {
      const body: PairingResponse = { serverId: identity.serverId, urls: pairing?.urls() ?? [] };
      return c.json(body);
    })
    .post('/pairing-codes', async (c) =>
      c.json(await createPairingCode({ db, clock }, c.get('deviceId'))),
    )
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
