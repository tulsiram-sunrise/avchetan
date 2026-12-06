import { createMonotonicClock } from '@avchetan/shared';
import {
  deviceSession,
  encodeKey,
  HEADERS,
  type KeyPair,
  newKeyPair,
  sealRequest,
} from '@avchetan/sync/protocol';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from './api-error';
import { loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import { pairDevice } from './device-keys';
import { sealedRequests } from './sealed';

const SETUP_SECRET = 'made-up-setup-secret-long-enough-for-32';
const PC = '0192a000-0000-7000-8000-0000000000a1';
const NOW = '2026-12-06T10:00:00.000Z';
const hub = newKeyPair();

let database: ServerDatabase;
let identity: ServerIdentity;

beforeEach(async () => {
  database = await openTestDatabase();
  const clock = createMonotonicClock({ source: () => Date.parse(NOW) });
  await database.migrate(() => clock.now());
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
});

afterEach(() => database.close());

function appWith(pairReplayEntries: number) {
  return new Hono()
    .use(
      '/v2/*',
      sealedRequests({
        db: database.db,
        serverId: identity.serverId,
        hubSecretKey: hub.secretKey,
        nowMs: () => Date.parse(NOW),
        onRefused: async () => undefined,
        pairReplayEntries,
      }),
    )
    .post('/v2/pair', (c) => c.json({}))
    .post('/v2/sync/pull', (c) => c.json({}))
    .onError((error, c) =>
      c.json({ code: error instanceof ApiError ? error.code : 'refused' }, 400),
    );
}

/** A sealed request from `deviceId`, signed with `keyPair`; a pairing one names that key. */
function sealed(path: string, deviceId: string, keyPair: KeyPair): Request {
  const requestId = crypto.randomUUID();
  const meta = { deviceId, sentAt: NOW, requestId, method: 'POST', path };
  const keys = deviceSession(keyPair.secretKey, hub.publicKey, {
    serverId: identity.serverId,
    deviceId,
  });
  if (!keys) throw new Error('unusable key');
  const body = sealRequest(keys, meta, new TextEncoder().encode('{}'));
  return new Request(`http://hub${path}`, {
    method: 'POST',
    headers: {
      [HEADERS.device]: deviceId,
      [HEADERS.requestId]: requestId,
      [HEADERS.sentAt]: NOW,
      ...(path === '/v2/pair' ? { [HEADERS.deviceKey]: encodeKey(keyPair.publicKey) } : {}),
    },
    body: new Uint8Array(body),
  });
}

describe('the replay guard (Day 16 security review)', () => {
  it('keeps pairing requests apart, so a flood of them never stops sync', async () => {
    const pc = newKeyPair();
    await pairDevice(
      {
        db: database.db,
        clock: createMonotonicClock({ source: () => Date.parse(NOW) }),
        serverId: identity.serverId,
        hubSecretKey: hub.secretKey,
        setupSecretHash: identity.tokenHash,
      },
      {
        credential: { kind: 'setup_secret', secret: SETUP_SECRET },
        deviceId: PC,
        publicKey: encodeKey(pc.publicKey),
        name: 'Made-up PC',
        platform: 'windows',
        extractionMode: 'self',
      },
    );
    const app = appWith(3);
    // Anyone can make a pairing request that opens: it is sealed with the caller's own key.
    for (let index = 0; index < 3; index += 1) {
      const response = await app.fetch(sealed('/v2/pair', crypto.randomUUID(), newKeyPair()));
      expect(response.status).toBe(200);
    }

    const flooded = await app.fetch(sealed('/v2/pair', crypto.randomUUID(), newKeyPair()));
    expect(await flooded.json()).toEqual({ code: 'busy' });

    const sync = await app.fetch(sealed('/v2/sync/pull', PC, pc));
    expect(sync.status).toBe(200);
  });
});
