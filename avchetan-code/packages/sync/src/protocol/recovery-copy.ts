import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { fromBase64Url, toBase64Url } from './base64url';
import {
  encodeFields,
  KEY_BYTES,
  NONCE_BYTES,
  newKeyPair,
  type Random,
  sharedSecret,
} from './envelope';

/**
 * A new recovery key's copy for one device (ADR-0037). The PC that makes the key seals it to each
 * other device's own X25519 public key (the one it paired with, ADR-0035) and leaves the copies
 * on the hub. Only the device's private key opens its copy, so the hub, which holds no device's
 * private key, can't.
 *
 * Layout, base64url: version (1 byte) ‖ ephemeral X25519 public key (32) ‖ nonce (24) ‖
 * XChaCha20-Poly1305 of the key's 32 bytes (32 + 16-byte tag) ‖ proof (32), 137 bytes in all.
 *
 * The key: HKDF-SHA-256 over the X25519 shared secret of the ephemeral key and the device's key,
 * salt the label, info the label, server ID, device ID, the new key's public half, and both
 * public keys. The header (version and ephemeral key) is the associated data. So a copy opens
 * only for that device, on that hub, as that recipient: one moved to another device or another
 * hub, or shown with another public half, fails.
 *
 * **The proof** (added in the v0.7.0 security review, 2026-12-18): a device's public key is no
 * secret, so the hub itself could seal a key of its own to every device and make them all adopt a
 * key it knows. The proof shows the copy comes from a device that holds the *old* recovery key,
 * which the hub never holds: HMAC-SHA-256 over the label, server ID, device ID, new public half
 * and everything before it in the copy, keyed by HKDF-SHA-256 of the old key's 32 bytes (salt the
 * proof label, info the proof label and server ID). A device checks it with the key it holds
 * before it opens the copy; without a match it asks for the key, as before v0.7.0.
 */

const VERSION = 1;
const LABEL = 'avchetan/2 recovery copy';
const PROOF_LABEL = `${LABEL} proof`;
const SECRET_BYTES = 32;
const TAG_BYTES = 16;
const PROOF_BYTES = 32;
const HEADER_BYTES = 1 + KEY_BYTES;
const SEALED_END = HEADER_BYTES + NONCE_BYTES + SECRET_BYTES + TAG_BYTES;
const COPY_BYTES = SEALED_END + PROOF_BYTES;

/** A sealed copy as it travels: 137 bytes, base64url (183 characters). */
export const recoveryCopySchema = z
  .string()
  .length(Math.ceil((COPY_BYTES * 4) / 3))
  .regex(/^[A-Za-z0-9_-]+$/);

/** What a copy is bound to. `recipient` is the new key's public half (`age1pq1…`). */
export type RecoveryCopyIds = { serverId: string; deviceId: string; recipient: string };

function copyKey(
  shared: Uint8Array,
  ephemeralPublic: Uint8Array,
  devicePublic: Uint8Array,
  ids: RecoveryCopyIds,
): Uint8Array {
  const info = encodeFields([
    LABEL,
    ids.serverId,
    ids.deviceId,
    ids.recipient,
    ephemeralPublic,
    devicePublic,
  ]);
  return hkdf(sha256, shared, utf8ToBytes(LABEL), info, KEY_BYTES);
}

/** The proof that the copy's maker holds the old key (`oldSecret`, its 32 bytes). */
function copyProof(oldSecret: Uint8Array, ids: RecoveryCopyIds, sealedPart: Uint8Array) {
  const key = hkdf(
    sha256,
    oldSecret,
    utf8ToBytes(PROOF_LABEL),
    encodeFields([PROOF_LABEL, ids.serverId]),
    KEY_BYTES,
  );
  const message = encodeFields([
    PROOF_LABEL,
    ids.serverId,
    ids.deviceId,
    ids.recipient,
    sealedPart,
  ]);
  return hmac(sha256, key, message);
}

/** Compares two proofs in time that doesn't depend on where they differ. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return diff === 0;
}

/**
 * Seals the new recovery key's 32 bytes for one device, with the proof made from the old key's
 * 32 bytes (`oldSecret`), which every device holds and the hub doesn't.
 */
export function sealRecoveryCopy(
  secret: Uint8Array,
  devicePublic: Uint8Array,
  ids: RecoveryCopyIds,
  oldSecret: Uint8Array,
  random: Random = randomBytes,
): string {
  if (secret.length !== SECRET_BYTES || oldSecret.length !== SECRET_BYTES) {
    throw new Error('invalid recovery copy input');
  }
  const ephemeral = newKeyPair(random);
  const shared = sharedSecret(ephemeral.secretKey, devicePublic);
  if (!shared) throw new Error('invalid recovery copy input');
  const key = copyKey(shared, ephemeral.publicKey, devicePublic, ids);
  const header = concatBytes(Uint8Array.of(VERSION), ephemeral.publicKey);
  const nonce = random(NONCE_BYTES);
  const sealedPart = concatBytes(
    header,
    nonce,
    xchacha20poly1305(key, nonce, header).encrypt(secret),
  );
  return toBase64Url(concatBytes(sealedPart, copyProof(oldSecret, ids, sealedPart)));
}

/**
 * The new recovery key's 32 bytes, or `null` if this copy isn't for this device's key, this hub
 * and this public half, wasn't made by a device holding `heldSecret` (the recovery key this
 * device holds now, its 32 bytes), or was changed.
 */
export function openRecoveryCopy(
  copy: string,
  deviceSecret: Uint8Array,
  devicePublic: Uint8Array,
  ids: RecoveryCopyIds,
  heldSecret: Uint8Array,
): Uint8Array | null {
  const bytes = fromBase64Url(copy);
  if (!bytes || bytes.length !== COPY_BYTES || bytes[0] !== VERSION) return null;
  const sealedPart = bytes.subarray(0, SEALED_END);
  // First: a copy the hub made itself (or one made from another old key) is never opened.
  if (!sameBytes(bytes.subarray(SEALED_END), copyProof(heldSecret, ids, sealedPart))) return null;
  const header = bytes.subarray(0, HEADER_BYTES);
  const ephemeralPublic = bytes.subarray(1, HEADER_BYTES);
  const nonce = bytes.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES);
  const shared = sharedSecret(deviceSecret, ephemeralPublic);
  if (!shared) return null;
  const key = copyKey(shared, ephemeralPublic, devicePublic, ids);
  try {
    return xchacha20poly1305(key, nonce, header).decrypt(
      bytes.subarray(HEADER_BYTES + NONCE_BYTES, SEALED_END),
    );
  } catch {
    // Another device's copy, another hub or public half, or a changed byte: the caller asks
    // for the key instead, as before v0.7.0.
    return null;
  }
}
