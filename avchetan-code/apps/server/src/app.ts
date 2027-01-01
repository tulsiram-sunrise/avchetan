import { randomUUID } from 'node:crypto';
import { type Clock, createLogger, errorFields, LlmError, type ModelCheck } from '@avchetan/shared';
import {
  type ErrorResponse,
  HEADERS,
  type HubCommandRequestParsed,
  type HubCommandResponse,
  type HubPlanRequest,
  type HubPlanResponse,
  type HubTeachRequest,
  type HubTeachResponse,
  type KeyPair,
  MAX_PUSH_BYTES,
  PROTOCOL_VERSION,
  type ServerProfile,
} from '@avchetan/sync/protocol';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ApiError } from './api-error';
import type { HubAsk } from './ask/hub-ask';
import type { ServerIdentity } from './auth';
import type { HubBrief } from './brief/hub-brief';
import type { ServerDb } from './db/client';
import { serverDeviceIdOf } from './device-keys';
import type { ServerDeviceHealth } from './fallback/server-device';
import { createRateLimiter, createSignInGuard, MAX_FROM_ADDRESS, MAX_PULLS } from './rate-limit';
import { askRoutes } from './routes/ask';
import { briefRoutes } from './routes/brief';
import { commandRoutes } from './routes/command';
import { deviceRoutes } from './routes/devices';
import { healthRoutes, legacyHealthRoutes } from './routes/health';
import { pairingRoutes } from './routes/pairing';
import { planRoutes } from './routes/plan';
import { searchRoutes } from './routes/search';
import { statusRoutes } from './routes/status';
import { syncRoutes } from './routes/sync';
import { teachRoutes } from './routes/teach';
import { logRefusal, type SealedSession, sealedRequests } from './sealed';
import { addressGroup } from './socket-address';

const log = createLogger('http');

export type AppDeps = {
  db: ServerDb;
  /** `tokenHash` is the setup secret's (protocol 1's `SYNC_TOKEN`), for pairing PCs. */
  identity: Pick<ServerIdentity, 'serverId' | 'dataEpoch' | 'tokenHash'>;
  /** The hub's X25519 key pair (ADR-0035): devices seal to its public half. */
  hubKey: KeyPair;
  clock: Clock;
  version: string;
  profile: ServerProfile;
  /** Wall clock in ms, for the rate limiter. */
  nowMs?: () => number;
  /** Off only in the sync bench (scripts/bench-sync.ts), which measures the work, not the limits. */
  deviceLimits?: boolean;
  /** After a device's push is applied: entries to organize, and search text to update. */
  onPush?: (deviceId: string, acked: readonly { table: string; id: string }[]) => void;
  /** The recovery key was set or replaced; an encrypted hub seals its data key to it. */
  onRecoveryKey?: ((recipient: string) => Promise<void>) | undefined;
  /** A device paired or was removed, or the recovery key changed (backups/hub-access.ts). */
  onAccessChanged?: (() => Promise<void>) | undefined;
  /** Search by meaning; absent when the server has no embedding model. */
  search?: { model: string; embed: (text: string) => Promise<number[]> };
  /** The addresses for the pairing QR code. */
  pairing?: { urls: () => string[] };
  /** Answers questions with the hub's model; absent when it has none. */
  ask?: HubAsk;
  /** Makes a day's daily brief with the hub's model; absent when it has none. */
  brief?: HubBrief;
  /** Reads an unknown `/` command with the hub's model; absent when it has none. */
  command?: (request: HubCommandRequestParsed) => Promise<HubCommandResponse>;
  /** Turns a wish into a recipe with the hub's model; absent when it has none. */
  teach?: (request: HubTeachRequest) => Promise<HubTeachResponse>;
  /** Reads what was typed for a day plan with the hub's model; absent when it has none. */
  plan?: (request: HubPlanRequest) => Promise<HubPlanResponse>;
  /** Whether the server's own models can be used, for the Setup check. */
  checkAi?: () => Promise<ModelCheck[]>;
  /**
   * Whether the server's own device is keeping up, for the Setup check: absent when it doesn't
   * organize entries.
   */
  organizing?: () => Promise<{ waitingLong: number; serverDevice: ServerDeviceHealth } | null>;
  /** The network address a request came from (Node's socket); absent in tests by default. */
  clientAddress?: (c: Context<AppEnv>) => string | undefined;
  /** Devices this server accepts (a leaked token can't register thousands). */
  maxDevices?: number;
  /** Waits before a failed sign-in's answer; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
};

/** Every request body but a push: questions, commands, searches and registrations are small. */
export const MAX_REQUEST_BYTES = 64 * 1024;
export type AppEnv = {
  Variables: { requestId: string; deviceId: string; sealed: SealedSession };
};

function errorBody(
  c: Context<AppEnv>,
  code: string,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): ErrorResponse {
  const requestId = c.get('requestId');
  return {
    error: { code, message, requestId, ...(details ? { details: { ...details } } : {}) },
  };
}

export function createApp(deps: AppDeps) {
  const { db, identity } = deps;
  const nowMs = deps.nowMs ?? Date.now;
  const rateLimited = createRateLimiter(nowMs);
  const pullsLimited = createRateLimiter(nowMs, MAX_PULLS);
  const addressLimited = createRateLimiter(nowMs, MAX_FROM_ADDRESS);
  const signIns = createSignInGuard(nowMs);
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const addressOf = (c: Context<AppEnv>) => addressGroup(deps.clientAddress?.(c) ?? 'unknown');
  const tooLarge = () => {
    throw new ApiError(413, 'payload_too_large', 'Send less at once');
  };
  const smallBody = bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: tooLarge });
  const pushBody = bodyLimit({ maxSize: MAX_PUSH_BYTES, onError: tooLarge });
  const signInFailed = async (c: Context<AppEnv>) => {
    const { delayMs, count } = signIns.failed(addressOf(c));
    // Counts only: never a key, a code or the address.
    if (count === 1 || count % 10 === 0) log.warn('sign-in failed', { failures: count });
    if (delayMs > 0) await sleep(delayMs);
  };
  const serverDeviceId = serverDeviceIdOf(identity.serverId);
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header(HEADERS.requestId, requestId);
    const started = performance.now();
    await next();
    // IDs and timings only, so the gaps between one device's pulls can be measured.
    log.debug('request', {
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      deviceId: c.req.header(HEADERS.device),
      durationMs: Math.round(performance.now() - started),
    });
  });

  // Protocol 1 is gone (ADR-0035, a hard switch). Its health check still answers, with a proof
  // no v0.5 app can match, so those apps send nothing and say "pair again"; the rest is 426.
  app.route('/v1', legacyHealthRoutes(deps));
  app.all('/v1/*', () => {
    throw new ApiError(
      426,
      'protocol_unsupported',
      'Update Avchetan, then pair this device again',
      {
        supported: PROTOCOL_VERSION,
      },
    );
  });

  // Public, because pairing and finding the hub ask it before they can seal anything.
  app.route('/v2', healthRoutes(deps));

  // Before signing in, so guessing keys or making up device IDs counts too.
  app.use('/v2/*', async (c, next) => {
    const retryAfter = addressLimited(addressOf(c));
    if (retryAfter !== null) {
      c.header('Retry-After', String(retryAfter));
      throw new ApiError(429, 'rate_limited', 'Too many requests');
    }
    await next();
  });

  app.use('/v2/*', (c, next) => (c.req.path === '/v2/sync/push' ? pushBody : smallBody)(c, next));

  app.use('/v2/*', async (c, next) => {
    if (Number(c.req.header(HEADERS.protocol)) !== PROTOCOL_VERSION) {
      throw new ApiError(426, 'protocol_unsupported', 'Update the app or the server', {
        supported: PROTOCOL_VERSION,
      });
    }
    await next();
  });

  app.use(
    '/v2/*',
    sealedRequests({
      db,
      serverId: identity.serverId,
      hubSecretKey: deps.hubKey.secretKey,
      // The hub's clock, as pushed rows are checked against (MAX_CLOCK_SKEW_MS).
      nowMs: () => Date.parse(deps.clock.now()),
      onRefused: async (c, reason) => {
        logRefusal(c.req.header(HEADERS.device), reason);
        await signInFailed(c);
      },
    }),
  );

  app.use('/v2/*', async (c, next) => {
    const deviceId = c.get('deviceId');
    const limit = c.req.path === '/v2/sync/pull' ? pullsLimited : rateLimited;
    // The server's own device (fallback/server-device.ts) signs in like any, but isn't limited.
    const unlimited = deviceId === serverDeviceId || deps.deviceLimits === false;
    const retryAfter = unlimited ? null : limit(deviceId);
    if (retryAfter !== null) {
      c.header('Retry-After', String(retryAfter));
      throw new ApiError(429, 'rate_limited', 'Too many requests');
    }
    await next();
    // Any key can seal a pairing request, so only its code or setup secret counts as signing in.
    if (c.req.path !== '/v2/pair' || c.res.ok) signIns.succeeded(addressOf(c));
    else if (c.res.status === 401) await signInFailed(c);
  });

  app.route('/v2', deviceRoutes(deps));
  app.route('/v2', syncRoutes(deps));
  app.route('/v2', statusRoutes(deps));
  app.route('/v2', searchRoutes(deps));
  app.route('/v2', askRoutes(deps));
  app.route('/v2', briefRoutes(deps));
  app.route('/v2', commandRoutes(deps));
  app.route('/v2', teachRoutes(deps));
  app.route('/v2', planRoutes(deps));
  app.route('/v2', pairingRoutes(deps));

  app.notFound((c) => c.json(errorBody(c, 'not_found', 'No such endpoint'), 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json(errorBody(c, error.code, error.message, error.details), error.status);
    }
    if (error instanceof LlmError) {
      // The hub's model failed (busy, too slow, not running): the device shows this code's
      // help, not "something went wrong". A fixed message, since a provider's may quote input.
      log.warn('model failed', {
        requestId: c.get('requestId'),
        path: c.req.path,
        code: error.code,
      });
      return c.json(errorBody(c, error.code, "The hub's model couldn't answer"), 503);
    }
    log.error('request failed', {
      requestId: c.get('requestId'),
      path: c.req.path,
      ...errorFields(error),
    });
    return c.json(errorBody(c, 'internal', 'Something went wrong on the server'), 500);
  });

  return app;
}
