import { err, ok, type Result } from '@avchetan/shared';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { fromBase64Url, toBase64Url } from './base64url';

/**
 * Protocol 2's envelope (ADR-0035). The hub and each device have an X25519 key pair; the hub's
 * public key reaches the device in the pairing QR and the device's public key reaches the hub
 * when it pairs. Both sides derive the same two keys (one per direction) with HKDF-SHA-256, and
 * every request body and every reply frame is sealed with XChaCha20-Poly1305 under a random
 * 24-byte nonce. What the hub must read before it can open a request (device, time, request ID,
 * method, path) travels in headers and is bound to the ciphertext as associated data, so none of
 * it can be changed. No token travels.
 *
 * Shared by the server and both apps. Pure JS (no WebCrypto), so it runs the same in Node, the
 * PC's webview and Hermes; only `crypto.getRandomValues` is needed, for keys and nonces.
 */

export const ENVELOPE_VERSION = 2;
export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;
const TAG_BYTES = 16;
const REQUEST_HEADER_BYTES = 1 + NONCE_BYTES;
const REPLY_HEADER_BYTES = 2 + NONCE_BYTES;
const FINAL_FLAG = 1;

const LABEL = 'avchetan/2';

/** A public key as it travels: 32 bytes, unpadded base64url (43 characters). */
export const publicKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/, 'Expected a 32-byte key in base64url');

export type KeyPair = { secretKey: Uint8Array; publicKey: Uint8Array };

/** Why a sealed message was refused. Never says more to the sender than "refused". */
export type EnvelopeFailure =
  /** Not shaped like a frame (version, length, encoding). */
  | 'malformed'
  /** The tag didn't match: wrong key, wrong device, or a changed byte or header. */
  | 'forged'
  /** Sent more than the allowed skew from the hub's clock. */
  | 'stale'
  /** A request ID already seen from this device inside the window. */
  | 'replayed'
  /** The replay guard is full; the hub asks the device to wait. */
  | 'busy';

/** One key for each direction, so a reply can never be passed off as a request. */
export type SessionKeys = { readonly request: Uint8Array; readonly reply: Uint8Array };

/** Who the two ends are; both go into the key derivation. */
export type SessionIds = { serverId: string; deviceId: string };

export type Random = (length: number) => Uint8Array;

export function newKeyPair(random: Random = randomBytes): KeyPair {
  const secretKey = random(KEY_BYTES);
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

export function publicKeyOf(secretKey: Uint8Array): Uint8Array {
  return x25519.getPublicKey(secretKey);
}

export function encodeKey(key: Uint8Array): string {
  return toBase64Url(key);
}

/** `null` unless it is exactly 32 bytes of canonical base64url. */
export function decodeKey(text: string): Uint8Array | null {
  const bytes = fromBase64Url(text);
  return bytes?.length === KEY_BYTES ? bytes : null;
}

/**
 * Each field as a 4-byte big-endian length and its UTF-8 bytes, so no two different lists of
 * fields encode the same (a device ID can't run into the path).
 */
export function encodeFields(fields: readonly (string | Uint8Array)[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const field of fields) {
    const bytes = typeof field === 'string' ? utf8ToBytes(field) : field;
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length);
    parts.push(length, bytes);
  }
  return concatBytes(...parts);
}

/** `null` when the peer's key is a low-order point (the shared secret would be all zero). */
export function sharedSecret(secretKey: Uint8Array, publicKey: Uint8Array): Uint8Array | null {
  try {
    const shared = x25519.getSharedSecret(secretKey, publicKey);
    return shared.some((byte) => byte !== 0) ? shared : null;
  } catch {
    // noble refuses low-order points itself; the caller treats it as a bad key.
    return null;
  }
}

function sessionKeys(
  shared: Uint8Array,
  hubPublic: Uint8Array,
  devicePublic: Uint8Array,
  ids: SessionIds,
): SessionKeys {
  const info = encodeFields([
    `${LABEL} session`,
    ids.serverId,
    ids.deviceId,
    hubPublic,
    devicePublic,
  ]);
  const okm = hkdf(sha256, shared, utf8ToBytes(LABEL), info, 2 * KEY_BYTES);
  return { request: okm.slice(0, KEY_BYTES), reply: okm.slice(KEY_BYTES) };
}

/** The device's side. `null` when the hub's key is unusable. */
export function deviceSession(
  deviceSecret: Uint8Array,
  hubPublic: Uint8Array,
  ids: SessionIds,
): SessionKeys | null {
  const shared = sharedSecret(deviceSecret, hubPublic);
  return shared && sessionKeys(shared, hubPublic, publicKeyOf(deviceSecret), ids);
}

/** The hub's side. `null` when the device's key is unusable (refuse it at pairing). */
export function hubSession(
  hubSecret: Uint8Array,
  devicePublic: Uint8Array,
  ids: SessionIds,
): SessionKeys | null {
  const shared = sharedSecret(hubSecret, devicePublic);
  return shared && sessionKeys(shared, publicKeyOf(hubSecret), devicePublic, ids);
}

/** What the hub reads from headers before it opens the body; all of it is authenticated. */
export type RequestMeta = {
  deviceId: string;
  /** UTC instant from the device's clock (`clock.now()`). */
  sentAt: string;
  /** UUID, new for every request; the replay guard remembers it. */
  requestId: string;
  method: string;
  /** Path without the query: protocol 2 sends every signed-in call's parameters sealed. */
  path: string;
};

function requestAad(meta: RequestMeta): Uint8Array {
  return encodeFields([
    `${LABEL} request`,
    meta.deviceId,
    meta.sentAt,
    meta.requestId,
    meta.method.toUpperCase(),
    meta.path,
  ]);
}

/** A request body: version byte, nonce, ciphertext and tag. */
export function sealRequest(
  keys: SessionKeys,
  meta: RequestMeta,
  plaintext: Uint8Array,
  random: Random = randomBytes,
): Uint8Array {
  const nonce = random(NONCE_BYTES);
  const sealed = xchacha20poly1305(keys.request, nonce, requestAad(meta)).encrypt(plaintext);
  return concatBytes(Uint8Array.of(ENVELOPE_VERSION), nonce, sealed);
}

/**
 * Opens a request body. Freshness and replay are checked after this succeeds (`ReplayGuard`), so
 * only an authentic request can take a place in the guard.
 */
export function openRequest(
  keys: SessionKeys,
  meta: RequestMeta,
  body: Uint8Array,
): Result<Uint8Array, EnvelopeFailure> {
  if (body.length < REQUEST_HEADER_BYTES + TAG_BYTES || body[0] !== ENVELOPE_VERSION) {
    return err('malformed');
  }
  const nonce = body.subarray(1, REQUEST_HEADER_BYTES);
  return decrypt(keys.request, nonce, requestAad(meta), body.subarray(REQUEST_HEADER_BYTES));
}

/**
 * Where a reply frame sits: a plain reply is frame 0 and final; a stream (Ask) numbers its frames
 * and marks the last, so frames can't be dropped, reordered, cut short or moved to another reply.
 */
export type ReplyFrame = {
  requestId: string;
  index: number;
  /**
   * The reply's HTTP status, bound in so nobody between can turn a refusal into a success or the
   * other way round (Day 16). A stream's frames go out under 200.
   */
  status?: number;
};

function replyAad(frame: ReplyFrame, flags: number): Uint8Array {
  const position = new Uint8Array(7);
  const view = new DataView(position.buffer);
  view.setUint32(0, frame.index);
  view.setUint8(4, flags);
  view.setUint16(5, frame.status ?? 200);
  return encodeFields([`${LABEL} reply`, frame.requestId, position]);
}

/** A reply frame: version byte, flags (1 = final), nonce, ciphertext and tag. */
export function sealReply(
  keys: SessionKeys,
  frame: ReplyFrame & { final: boolean },
  plaintext: Uint8Array,
  random: Random = randomBytes,
): Uint8Array {
  const flags = frame.final ? FINAL_FLAG : 0;
  const nonce = random(NONCE_BYTES);
  const sealed = xchacha20poly1305(keys.reply, nonce, replyAad(frame, flags)).encrypt(plaintext);
  return concatBytes(Uint8Array.of(ENVELOPE_VERSION, flags), nonce, sealed);
}

export function openReply(
  keys: SessionKeys,
  frame: ReplyFrame,
  body: Uint8Array,
): Result<{ plaintext: Uint8Array; final: boolean }, EnvelopeFailure> {
  const flags = body[1];
  if (
    body.length < REPLY_HEADER_BYTES + TAG_BYTES ||
    body[0] !== ENVELOPE_VERSION ||
    (flags !== 0 && flags !== FINAL_FLAG)
  ) {
    return err('malformed');
  }
  const nonce = body.subarray(2, REPLY_HEADER_BYTES);
  const opened = decrypt(
    keys.reply,
    nonce,
    replyAad(frame, flags),
    body.subarray(REPLY_HEADER_BYTES),
  );
  return opened.ok ? ok({ plaintext: opened.value, final: flags === FINAL_FLAG }) : opened;
}

function decrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  aad: Uint8Array,
  sealed: Uint8Array,
): Result<Uint8Array, EnvelopeFailure> {
  try {
    return ok(xchacha20poly1305(key, nonce, aad).decrypt(sealed));
  } catch {
    // The only failure left after the length check is a tag that doesn't match.
    return err('forged');
  }
}
