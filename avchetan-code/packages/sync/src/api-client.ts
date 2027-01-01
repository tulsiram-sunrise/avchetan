import { type HttpFetch, LlmError, newId, SyncError } from '@avchetan/shared';
import type { z } from 'zod';
import {
  type AskEvent,
  askEventSchema,
  briefResponseSchema,
  type DeviceCredentials,
  deviceSession,
  encodeKey,
  errorResponseSchema,
  HEADERS,
  type HealthResponse,
  type HubAskRequest,
  type HubAskResult,
  type HubBriefRequest,
  type HubBriefResponse,
  healthResponseSchema,
  type KeyPair,
  type NewRecoveryKeyRequest,
  newRecoveryKeyResponseSchema,
  openSealedReply,
  type PairingCodeRequest,
  type PairingCodeResponse,
  type PairingResponse,
  type PairRequest,
  type PairResponse,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  pairingCodeResponseSchema,
  pairingResponseSchema,
  pairResponseSchema,
  pullResponseSchema,
  pushResponseSchema,
  type RecoveryCopyResponse,
  type RecoveryKeyDevicesResponse,
  type RegisterDeviceRequest,
  readSealedEvents,
  recoveryCopyResponseSchema,
  recoveryCopyTakenResponseSchema,
  recoveryKeyDevicesResponseSchema,
  recoveryRecipientResponseSchema,
  registerDeviceResponseSchema,
  removeDeviceResponseSchema,
  type SearchRequest,
  type SearchResponse,
  type SessionKeys,
  type StatusResponse,
  searchResponseSchema,
  sendSealed,
  statusResponseSchema,
} from './protocol';
import * as words from './protocol/command';

const TIMEOUT_MS = 30_000;
/** `/v2/health` decides which address to use, so a dead one has to fail fast. */
const HEALTH_TIMEOUT_MS = 4_000;
/**
 * A local model on a processor may take minutes to answer. Longer than the hub's own limit for
 * Ask with a local model (6 minutes, core's ask.ts), so the hub's answer or error arrives first.
 */
const SLOW = { timeoutMs: 420_000 };
/** Ask waits on it, and falls back to searching by words. */
const SEARCH_TIMEOUT_MS = 10_000;

function failure(status: number, body: unknown): SyncError {
  const parsed = errorResponseSchema.safeParse(body);
  return new SyncError(
    parsed.success ? parsed.data.error.code : 'server_error',
    parsed.success ? parsed.data.error.message : 'The server sent an error',
    { details: { status } },
  );
}

function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new SyncError('bad_response', 'The server sent something unexpected', {
      details: { issues: parsed.error.issues.length },
    });
  }
  return parsed.data;
}

async function reach(send: () => Promise<Response>): Promise<Response> {
  try {
    return await send();
  } catch (error) {
    throw new SyncError('server_unreachable', 'The server did not answer', { cause: error });
  }
}

/**
 * Needs no key: it picks an address and identifies the server. With `challenge` (a fresh key,
 * hub-key-proof.ts), the hub also proves it holds the key this device was paired with.
 */
export async function fetchHealth(
  fetch: HttpFetch,
  baseUrl: string,
  challenge?: string,
): Promise<HealthResponse> {
  const query = challenge ? `?challenge=${encodeURIComponent(challenge)}` : '';
  const response = await reach(() =>
    fetch(`${baseUrl}/v2/health${query}`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) }),
  );
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw failure(response.status, body);
  return parse(healthResponseSchema, body);
}

type Transport = {
  fetch: HttpFetch;
  baseUrl: string;
  deviceId: string;
  keys: SessionKeys;
  /** UTC instant for `X-Avchetan-Sent-At`: the store's `clock.now()`. */
  now: () => string;
};

async function call<T extends z.ZodType>(
  transport: Transport,
  route: string,
  body: unknown,
  schema: T,
  options: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<z.output<T>> {
  const requestId = newId();
  const response = await reach(() =>
    sendSealed(transport.fetch, transport.baseUrl, transport.keys, transport.deviceId, {
      route,
      body,
      sentAt: transport.now(),
      requestId,
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
      ...(options.headers ? { headers: options.headers } : {}),
    }),
  );
  const reply = await openSealedReply(response, transport.keys, requestId);
  if (!reply.ok) throw failure(reply.status, reply.body);
  return parse(schema, reply.body);
}

function sessionFor(credentials: DeviceCredentials): SessionKeys {
  const keys = deviceSession(credentials.secretKey, credentials.hubPublicKey, credentials);
  if (!keys) throw new SyncError('unauthorized', 'This device’s key for the hub can’t be used');
  return keys;
}

export type ApiClientOptions = {
  fetch: HttpFetch;
  baseUrl: string;
  credentials: DeviceCredentials;
  now: () => string;
};

/** The only way apps reach the server (docs/conventions/api.md): every call sealed (ADR-0035). */
export function createApiClient({ fetch, baseUrl, credentials, now }: ApiClientOptions) {
  const transport: Transport = {
    fetch,
    baseUrl,
    deviceId: credentials.deviceId,
    keys: sessionFor(credentials),
    now,
  };

  return {
    async register(device: RegisterDeviceRequest): Promise<void> {
      await call(transport, '/devices/register', device, registerDeviceResponseSchema);
    },
    push(request: PushRequest): Promise<PushResponse> {
      return call(transport, '/sync/push', request, pushResponseSchema);
    },
    pull(cursor: number, limit?: number): Promise<PullResponse> {
      return call(
        transport,
        '/sync/pull',
        { cursor, ...(limit !== undefined ? { limit } : {}) },
        pullResponseSchema,
      );
    },
    search(request: SearchRequest): Promise<SearchResponse> {
      return call(transport, '/search', request, searchResponseSchema, {
        timeoutMs: SEARCH_TIMEOUT_MS,
      });
    },
    /** The hub answers with its own model, streamed as sealed server-sent events. */
    async ask(request: HubAskRequest, onText: (text: string) => void): Promise<HubAskResult> {
      const requestId = newId();
      const response = await reach(() =>
        sendSealed(fetch, baseUrl, transport.keys, transport.deviceId, {
          route: '/ask',
          body: request,
          sentAt: now(),
          requestId,
          signal: AbortSignal.timeout(SLOW.timeoutMs),
        }),
      );
      if (!response.ok || !response.body) {
        const reply = await openSealedReply(response, transport.keys, requestId);
        throw failure(reply.status, reply.body);
      }
      for await (const frame of readSealedEvents(response.body, transport.keys, requestId)) {
        const event: AskEvent = parse(askEventSchema, frame);
        if (event.type === 'text') onText(event.text);
        else if (event.type === 'done') return { answer: event.answer, sources: event.sources };
        else {
          // The hub's model failed: the same codes, and fixes, as a model on this device.
          const ErrorClass = event.code.startsWith('llm_') ? LlmError : SyncError;
          throw new ErrorClass(event.code, event.message);
        }
      }
      throw new SyncError('bad_response', 'The hub stopped before finishing the answer');
    },
    brief(request: HubBriefRequest): Promise<HubBriefResponse> {
      return call(transport, '/brief', request, briefResponseSchema, SLOW);
    },
    command: (request: words.HubCommandRequest) =>
      call(transport, '/command', request, words.commandResponseSchema, SLOW),
    teach: (request: words.HubTeachRequest) =>
      call(transport, '/teach', request, words.teachResponseSchema, SLOW),
    plan: (request: words.HubPlanRequest) =>
      call(transport, '/plan', request, words.planResponseSchema, SLOW),
    pairing(): Promise<PairingResponse> {
      return call(transport, '/pairing', {}, pairingResponseSchema);
    },
    /**
     * A one-time code for a new device's QR; only a paired PC gets one. The recovery key sealed
     * for the new device (ADR-0036) waits on the hub with the code.
     */
    pairingCode(request: PairingCodeRequest = {}): Promise<PairingCodeResponse> {
      return call(transport, '/pairing-codes', request, pairingCodeResponseSchema);
    },
    /** Sets the hub's recovery key public half if none is set; answers the hub's (ADR-0036). */
    async recoveryRecipient(recipient: string): Promise<string> {
      const answer = await call(
        transport,
        '/recovery-recipient',
        { recipient },
        recoveryRecipientResponseSchema,
      );
      return answer.recipient;
    },
    /** Who a new recovery key is sealed for, with their keys; only a paired PC may ask (ADR-0037). */
    recoveryKeyDevices(): Promise<RecoveryKeyDevicesResponse> {
      return call(transport, '/recovery-key/devices', {}, recoveryKeyDevicesResponseSchema);
    },
    /** Replaces the hub's recovery key, leaving a sealed copy for every device (ADR-0037). */
    async newRecoveryKey(request: NewRecoveryKeyRequest): Promise<string> {
      const answer = await call(transport, '/recovery-key', request, newRecoveryKeyResponseSchema);
      return answer.recipient;
    },
    /** The hub's recovery key and this device's sealed copy of it, if a PC left one. */
    recoveryCopy(): Promise<RecoveryCopyResponse> {
      return call(transport, '/recovery-key/copy', {}, recoveryCopyResponseSchema);
    },
    /** This device kept the key with this public half, so the hub drops its copy. */
    async recoveryCopyTaken(recipient: string): Promise<void> {
      await call(
        transport,
        '/recovery-key/copy/taken',
        { recipient },
        recoveryCopyTakenResponseSchema,
      );
    },
    /** Stops another device's key on the hub; only a paired PC may (security spec §5). */
    async removeDevice(deviceId: string): Promise<void> {
      await call(transport, '/devices/remove', { deviceId }, removeDeviceResponseSchema);
    },
    status(): Promise<StatusResponse> {
      return call(transport, '/status', {}, statusResponseSchema);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/**
 * Asks the hub to keep this device's new public key. The request is sealed with the new key
 * itself, which travels in a header, so only the holder of its private half can pair it.
 */
export async function requestPairing(options: {
  fetch: HttpFetch;
  baseUrl: string;
  serverId: string;
  deviceId: string;
  hubPublicKey: Uint8Array;
  keyPair: KeyPair;
  now: () => string;
  request: PairRequest;
}): Promise<PairResponse> {
  const { keyPair } = options;
  const keys = sessionFor({
    serverId: options.serverId,
    deviceId: options.deviceId,
    secretKey: keyPair.secretKey,
    hubPublicKey: options.hubPublicKey,
  });
  return call(
    {
      fetch: options.fetch,
      baseUrl: options.baseUrl,
      deviceId: options.deviceId,
      keys,
      now: options.now,
    },
    '/pair',
    options.request,
    pairResponseSchema,
    { headers: { [HEADERS.deviceKey]: encodeKey(keyPair.publicKey) } },
  );
}
