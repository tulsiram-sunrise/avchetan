import { devices } from '@avchetan/db/pg';
import { createLogger } from '@avchetan/shared';
import {
  decodeKey,
  type EnvelopeFailure,
  HEADERS,
  hubSession,
  MAX_CLOCK_SKEW_MS,
  openRequest,
  ReplayGuard,
  type RequestMeta,
  SEALED_CONTENT_TYPE,
  type SessionKeys,
  sealReply,
  toBase64Url,
} from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { ApiError } from './api-error';
import type { ServerDb } from './db/client';

const log = createLogger('auth');

/** What the sealed middleware knows once a request has opened (ADR-0035). */
export type SealedSession = {
  keys: SessionKeys;
  /** The device's own request ID: replies are bound to it. */
  requestId: string;
  /** The opened body. */
  plaintext: Uint8Array;
};

/** Every refusal before a session exists looks the same, so it can't be used to probe keys. */
const REFUSED = () =>
  new ApiError(401, 'unauthorized', 'This device isn’t paired with this hub. Pair it again');

export type RefusalReason = EnvelopeFailure | 'unknown_device' | 'bad_headers' | 'bad_key';

const uuid = z.uuid();
const PAIR_PATH = '/v2/pair';
/** Session keys are cached per device; a removed or re-paired device's key no longer matches. */
const MAX_CACHED_SESSIONS = 1_000;

export type SealedDeps = {
  db: ServerDb;
  serverId: string;
  hubSecretKey: Uint8Array;
  nowMs: () => number;
  /** Counts the refusal (and may wait) before the 401 goes out. */
  onRefused: (c: Context, reason: RefusalReason) => Promise<void>;
  /** How many pairing requests the pairing guard holds at once (tests make it small). */
  pairReplayEntries?: number;
};

/**
 * Opens every signed-in request: find the device's key, open the body, and only then check that
 * it is fresh and new, so only authentic requests take a place in the replay guard. The reply the
 * route made is sealed on the way out; a stream (Ask) seals its own frames.
 */
export function sealedRequests(deps: SealedDeps): MiddlewareHandler {
  const guard = new ReplayGuard({ windowMs: MAX_CLOCK_SKEW_MS });
  // Anyone can make a pairing request that opens (its key is the caller's own), so pairing gets
  // its own small guard: a flood of them can slow pairing, never the devices' sync (Day 16).
  const pairGuard = new ReplayGuard({
    windowMs: MAX_CLOCK_SKEW_MS,
    maxEntries: deps.pairReplayEntries ?? 5_000,
  });
  const sessions = new Map<string, { publicKey: string; keys: SessionKeys }>();

  /** The device's session keys, and whether a paired PC removed it (it still signs, and is told). */
  async function keysFor(
    deviceId: string,
    path: string,
    c: Context,
  ): Promise<{ keys: SessionKeys; removed: boolean } | null> {
    const ids = { serverId: deps.serverId, deviceId };
    if (path === PAIR_PATH) {
      // The key the device asks the hub to keep; pairing checks its code or secret.
      const claimed = decodeKey(c.req.header(HEADERS.deviceKey) ?? '');
      const keys = claimed && hubSession(deps.hubSecretKey, claimed, ids);
      return keys ? { keys, removed: false } : null;
    }
    const [device] = await deps.db
      .select({ publicKey: devices.publicKey, removedAt: devices.removedAt })
      .from(devices)
      .where(eq(devices.id, deviceId));
    if (!device?.publicKey) return null;
    const removed = device.removedAt !== null;
    const cached = sessions.get(deviceId);
    if (cached?.publicKey === device.publicKey) return { keys: cached.keys, removed };
    const devicePublic = decodeKey(device.publicKey);
    const keys = devicePublic && hubSession(deps.hubSecretKey, devicePublic, ids);
    if (!keys) return null;
    if (sessions.size >= MAX_CACHED_SESSIONS) sessions.clear();
    sessions.set(deviceId, { publicKey: device.publicKey, keys });
    return { keys, removed };
  }

  return async (c, next) => {
    const refuse = async (reason: RefusalReason): Promise<never> => {
      await deps.onRefused(c, reason);
      throw REFUSED();
    };
    const deviceId = c.req.header(HEADERS.device) ?? '';
    const sentAt = c.req.header(HEADERS.sentAt) ?? '';
    const requestId = c.req.header(HEADERS.requestId) ?? '';
    if (
      c.req.method !== 'POST' ||
      !uuid.safeParse(deviceId).success ||
      !uuid.safeParse(requestId).success ||
      sentAt.length > 40
    ) {
      return refuse('bad_headers');
    }
    const meta: RequestMeta = { deviceId, sentAt, requestId, method: 'POST', path: c.req.path };
    const found = await keysFor(deviceId, c.req.path, c);
    if (!found) return refuse(c.req.path === PAIR_PATH ? 'bad_key' : 'unknown_device');
    const { keys } = found;

    const opened = openRequest(keys, meta, new Uint8Array(await c.req.arrayBuffer()));
    if (!opened.ok) return refuse(opened.error);
    const nowMs = deps.nowMs();
    const admitted = (c.req.path === PAIR_PATH ? pairGuard : guard).admit(
      deviceId,
      requestId,
      sentAt,
      nowMs,
    );
    if (!admitted.ok) {
      if (admitted.error === 'busy') {
        c.header('Retry-After', '60');
        throw new ApiError(503, 'busy', 'The hub is busy. Try again in a minute');
      }
      if (admitted.error === 'stale') {
        // It opened, so only the device's own key made it: a clock that is off, not a probe.
        // Said sealed, so nobody between can make the device believe its clock is wrong.
        log.warn('request refused', { reason: 'stale', deviceId });
        c.res = sealedJson(keys, requestId, 400, {
          error: {
            code: 'clock_skew',
            message: 'This device’s clock is wrong',
            requestId: c.get('requestId'),
            details: { serverTime: new Date(nowMs).toISOString() },
          },
        });
        return;
      }
      return refuse(admitted.error);
    }

    if (found.removed) {
      // Authentic, so this is the removed device itself: tell it, sealed, so only it learns this
      // (security spec §5). Pairing again brings it back.
      log.warn('request refused', { reason: 'removed_device', deviceId });
      c.res = sealedJson(keys, requestId, 401, {
        error: {
          code: 'device_removed',
          message: 'This device was removed from your hub. Pair it again to sync',
          requestId: c.get('requestId'),
        },
      });
      return;
    }

    c.set('deviceId', deviceId);
    c.set('sealed', { keys, requestId, plaintext: opened.value } satisfies SealedSession);
    await next();

    // A stream seals each frame itself (sealedFrame).
    if (c.res.headers.get('Content-Type')?.startsWith('text/event-stream')) return;
    const plain = new Uint8Array(await c.res.arrayBuffer());
    const status = c.res.status;
    const sealed = sealReply(keys, { requestId, index: 0, final: true, status }, plain);
    const headers = new Headers(c.res.headers);
    headers.set('Content-Type', SEALED_CONTENT_TYPE);
    headers.delete('Content-Length');
    c.res = new Response(new Uint8Array(sealed), { status: c.res.status, headers });
  };
}

function sealedJson(keys: SessionKeys, requestId: string, status: number, body: unknown): Response {
  const plain = new TextEncoder().encode(JSON.stringify(body));
  const sealed = sealReply(keys, { requestId, index: 0, final: true, status }, plain);
  return new Response(new Uint8Array(sealed), {
    status,
    headers: { 'Content-Type': SEALED_CONTENT_TYPE },
  });
}

/** One frame of a sealed stream, as a server-sent event's data (ADR-0035). */
export function sealedFrame(
  session: SealedSession,
  index: number,
  final: boolean,
  value: unknown,
): string {
  const plain = new TextEncoder().encode(JSON.stringify(value));
  return toBase64Url(
    sealReply(session.keys, { requestId: session.requestId, index, final }, plain),
  );
}

/** Logged as a code with the device ID (only when it is one), never the body. */
export function logRefusal(deviceId: string | undefined, reason: RefusalReason): void {
  log.warn('request refused', {
    reason,
    ...(deviceId && uuid.safeParse(deviceId).success ? { deviceId } : {}),
  });
}
