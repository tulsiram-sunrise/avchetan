import { randomBytes } from 'node:crypto';
import { createLogger, toAppError } from '@avchetan/shared';
import { encodeKey, hubKeyProof, PROTOCOL_VERSION } from '@avchetan/sync/protocol';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { ApiError } from '../api-error';
import type { AppDeps, AppEnv } from '../app';

const log = createLogger('http');

/** Health is public, so its database check is reused for a second: a flood can't load it. */
const CHECK_KEPT_MS = 1_000;

/** A v0.5 app's challenge (ADR-0033): 32 to 128 hex characters. */
const LEGACY_CHALLENGE = /^[0-9a-f]{32,128}$/;

function databaseCheck({ db, nowMs = Date.now }: AppDeps) {
  let checkedAt = Number.NEGATIVE_INFINITY;
  return async () => {
    if (nowMs() - checkedAt < CHECK_KEPT_MS) return;
    try {
      await db.execute(sql`select 1`);
      checkedAt = nowMs();
    } catch (error) {
      log.error('database check failed', { code: toAppError(error).code });
      throw new ApiError(503, 'unavailable', 'The database is not answering');
    }
  };
}

/**
 * `GET /v2/health?challenge=<key>`: open without signing in, so a device can find its hub on
 * several addresses. The hub proves it holds the private half of the key in the pairing QR
 * (ADR-0035).
 */
export function healthRoutes(deps: AppDeps) {
  const { identity, version, hubKey } = deps;
  const check = databaseCheck(deps);
  return new Hono<AppEnv>().get('/health', async (c) => {
    await check();
    const challenge = c.req.query('challenge');
    const proof = challenge ? hubKeyProof(hubKey.secretKey, identity.serverId, challenge) : null;
    return c.json({
      status: 'ok',
      version,
      serverId: identity.serverId,
      dataEpoch: identity.dataEpoch,
      protocol: PROTOCOL_VERSION,
      hubPublicKey: encodeKey(hubKey.publicKey),
      ...(proof ? { proof } : {}),
    });
  });
}

/**
 * `GET /v1/health` for apps from v0.5: it answers a challenge with a proof that can't match, so
 * such an app sends nothing (not even the old token, now the setup secret) and shows its
 * "pair again" message. Every other `/v1` route answers 426.
 */
export function legacyHealthRoutes(deps: AppDeps) {
  const { identity, version } = deps;
  const check = databaseCheck(deps);
  return new Hono<AppEnv>().get('/health', async (c) => {
    await check();
    const challenge = c.req.query('challenge');
    const proof =
      challenge && LEGACY_CHALLENGE.test(challenge) ? randomBytes(32).toString('hex') : undefined;
    return c.json({
      status: 'ok',
      version,
      serverId: identity.serverId,
      dataEpoch: identity.dataEpoch,
      protocol: PROTOCOL_VERSION,
      ...(proof ? { proof } : {}),
    });
  });
}
