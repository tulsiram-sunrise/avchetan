import { type HttpFetch, SyncError } from '@avchetan/shared';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { fromBase64Url } from './base64url';
import { openReply, type RequestMeta, type SessionKeys, sealRequest } from './envelope';
import { HEADERS } from './headers';

/**
 * Protocol 2 over HTTP (ADR-0035): a device's sealed `POST /v2/<route>` and the hub's sealed
 * answer. Shared by the apps' API client, the hub's own device and the tests.
 */

export const SEALED_CONTENT_TYPE = 'application/octet-stream';

const PROTOCOL = '2';

/** What a device holds to sign in, all from pairing: its own key and the hub's public key. */
export type DeviceCredentials = {
  serverId: string;
  deviceId: string;
  secretKey: Uint8Array;
  hubPublicKey: Uint8Array;
};

export type SealedCall = {
  /** The route under `/v2`, such as `/sync/push`. */
  route: string;
  body: unknown;
  /** UTC instant from the device's `clock.now()`. */
  sentAt: string;
  /** A new UUID for every request. */
  requestId: string;
  signal?: AbortSignal;
  /** Plain headers besides the protocol's own: only pairing's `X-Avchetan-Device-Key`. */
  headers?: Readonly<Record<string, string>>;
};

/** The headers that carry a request's associated data; the hub reads them before opening it. */
export function sealedHeaders(meta: RequestMeta): Record<string, string> {
  return {
    'Content-Type': SEALED_CONTENT_TYPE,
    [HEADERS.protocol]: PROTOCOL,
    [HEADERS.device]: meta.deviceId,
    [HEADERS.sentAt]: meta.sentAt,
    [HEADERS.requestId]: meta.requestId,
  };
}

/** Seals the call's JSON and sends it. The answer is opened by the caller. */
export function sendSealed(
  fetch: HttpFetch,
  baseUrl: string,
  keys: SessionKeys,
  deviceId: string,
  call: SealedCall,
): Promise<Response> {
  const path = `/v2${call.route}`;
  const meta: RequestMeta = {
    deviceId,
    sentAt: call.sentAt,
    requestId: call.requestId,
    method: 'POST',
    path,
  };
  const sealed = sealRequest(keys, meta, utf8ToBytes(JSON.stringify(call.body ?? {})));
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { ...sealedHeaders(meta), ...call.headers },
    body: new Uint8Array(sealed),
    ...(call.signal ? { signal: call.signal } : {}),
  });
}

export type SealedReply = { status: number; ok: boolean; body: unknown };

const decoder = () => new TextDecoder('utf-8', { fatal: true });

function unreadable(): never {
  throw new SyncError('bad_response', 'The hub’s answer could not be opened');
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(decoder().decode(bytes));
  } catch {
    return unreadable();
  }
}

/**
 * The refusals a hub makes before it knows the device, the only ones that come unsealed. Any other
 * code in a plain answer (`device_removed`, `clock_skew`) is something between the device and the
 * hub speaking, so it is read as a reply that couldn't be opened (Day 16 security review).
 */
const PLAIN_REFUSALS: ReadonlySet<string> = new Set([
  'unauthorized',
  'protocol_unsupported',
  'rate_limited',
  'payload_too_large',
  'busy',
]);

function plainRefusal(body: unknown): unknown {
  const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code;
  if (typeof code === 'string' && PLAIN_REFUSALS.has(code)) return body;
  return { error: { code: 'bad_response', message: 'The hub’s answer could not be opened' } };
}

/**
 * Opens a plain (one-frame) answer. A refusal made before the hub knew the device (401, 426,
 * 429, 413) comes as plain JSON and carries nothing private; a success that isn't sealed is
 * never accepted, so whoever is between the device and the hub can't make one up.
 */
export async function openSealedReply(
  response: Response,
  keys: SessionKeys,
  requestId: string,
): Promise<SealedReply> {
  const sealed = response.headers.get('Content-Type')?.startsWith(SEALED_CONTENT_TYPE);
  if (!sealed) {
    if (response.ok) unreadable();
    const body: unknown = await response.json().catch(() => undefined);
    return { status: response.status, ok: false, body: plainRefusal(body) };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const opened = openReply(keys, { requestId, index: 0, status: response.status }, bytes);
  if (!opened.ok || !opened.value.final) unreadable();
  return { status: response.status, ok: response.ok, body: parseJson(opened.value.plaintext) };
}

/**
 * The frames of a sealed stream (Ask's server-sent events): one base64url frame per `data:`
 * line, numbered from 0. A frame out of order, changed, or a stream that ends before its final
 * frame fails, so nobody between can drop, reorder or cut short an answer.
 */
export async function* readSealedEvents(
  body: ReadableStream<Uint8Array>,
  keys: SessionKeys,
  requestId: string,
): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const text = new TextDecoder();
  let buffer = '';
  let index = 0;
  while (true) {
    const { done, value } = await reader.read();
    // On the whole buffer, so a \r\n split across two chunks is still one line end.
    buffer = (buffer + text.decode(value, { stream: !done })).replace(/\r\n/g, '\n');
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      const data = buffer
        .slice(0, end)
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('');
      buffer = buffer.slice(end + 2);
      if (data) {
        const frame = fromBase64Url(data);
        const opened = frame ? openReply(keys, { requestId, index }, frame) : null;
        if (!opened?.ok) unreadable();
        index += 1;
        yield parseJson(opened.value.plaintext);
        if (opened.value.final) {
          await reader.cancel().catch(() => undefined);
          return;
        }
      }
      end = buffer.indexOf('\n\n');
    }
    if (done) throw new SyncError('bad_response', 'The hub stopped before finishing the answer');
  }
}
