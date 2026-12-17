import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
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
 * XChaCha20-Poly1305 of the key's 32 bytes (32 + 16-byte tag), 105 bytes in all.
 *
 * The key: HKDF-SHA-256 over the X25519 shared secret of the ephemeral key and the device's key,
 * salt the label, info the label, server ID, device ID, the new key's public half, and both
 * public keys. The header (version and ephemeral key) is the associated data. So a copy opens
 * only for that device, on that hub, as that recipient: one moved to another device or another
 * hub, or shown with another public half, fails.
 */

const VERSION = 1;
const LABEL = 'avchetan/2 recovery copy';
const SECRET_BYTES = 32;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + KEY_BYTES;
const COPY_BYTES = HEADER_BYTES + NONCE_BYTES + SECRET_BYTES + TAG_BYTES;

/** A sealed copy as it travels: 105 bytes, base64url (140 characters). */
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

/** Seals the new recovery key's 32 bytes for one device. */
export function sealRecoveryCopy(
  secret: Uint8Array,
  devicePublic: Uint8Array,
  ids: RecoveryCopyIds,
  random: Random = randomBytes,
): string {
  if (secret.length !== SECRET_BYTES) throw new Error('invalid recovery copy input');
  const ephemeral = newKeyPair(random);
  const shared = sharedSecret(ephemeral.secretKey, devicePublic);
  if (!shared) throw new Error('invalid recovery copy input');
  const key = copyKey(shared, ephemeral.publicKey, devicePublic, ids);
  const header = concatBytes(Uint8Array.of(VERSION), ephemeral.publicKey);
  const nonce = random(NONCE_BYTES);
  const sealed = xchacha20poly1305(key, nonce, header).encrypt(secret);
  return toBase64Url(concatBytes(header, nonce, sealed));
}

/**
 * The new recovery key's 32 bytes, or `null` if this copy isn't for this device's key, this hub
 * and this public half, or was changed.
 */
export function openRecoveryCopy(
  copy: string,
  deviceSecret: Uint8Array,
  devicePublic: Uint8Array,
  ids: RecoveryCopyIds,
): Uint8Array | null {
  const bytes = fromBase64Url(copy);
  if (!bytes || bytes.length !== COPY_BYTES || bytes[0] !== VERSION) return null;
  const header = bytes.subarray(0, HEADER_BYTES);
  const ephemeralPublic = bytes.subarray(1, HEADER_BYTES);
  const nonce = bytes.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES);
  const shared = sharedSecret(deviceSecret, ephemeralPublic);
  if (!shared) return null;
  const key = copyKey(shared, ephemeralPublic, devicePublic, ids);
  try {
    return xchacha20poly1305(key, nonce, header).decrypt(
      bytes.subarray(HEADER_BYTES + NONCE_BYTES),
    );
  } catch {
    // Another device's copy, another hub or public half, or a changed byte: the caller asks
    // for the key instead, as before v0.7.0.
    return null;
  }
}
