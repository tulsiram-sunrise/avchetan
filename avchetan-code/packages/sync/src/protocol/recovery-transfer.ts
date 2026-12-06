import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, randomBytes } from '@noble/hashes/utils.js';
import { bech32 } from '@scure/base';
import { z } from 'zod';
import { fromBase64Url, toBase64Url } from './base64url';
import { encodeFields, KEY_BYTES, NONCE_BYTES, type Random } from './envelope';

/**
 * How the recovery key reaches a new device through pairing (ADR-0036, security spec §4). The
 * PC that makes a pairing code also makes a one-time **transfer key**, which goes only into the
 * QR (after `#`) and the copied text. The PC leaves the recovery key on the hub sealed with it;
 * the hub hands the sealed copy to the device that uses the code and then forgets it. The hub
 * never holds the transfer key, so it never sees the recovery key.
 */

const VERSION = 1;
const LABEL = 'avchetan/2 recovery transfer';
const SECRET_BYTES = 32;
const TAG_BYTES = 16;
const SEALED_BYTES = 1 + NONCE_BYTES + SECRET_BYTES + TAG_BYTES;

/**
 * The recovery key's public half, an age hybrid post-quantum recipient (`age1pq1…`: a 1,216-byte
 * ML-KEM-768 + X25519 public key, 1,952 bech32 characters with the checksum). The hub keeps it so
 * it can encrypt its own backups without holding the key.
 */
export const recoveryRecipientSchema = z
  .string()
  .regex(
    /^age1pq1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{1952}$/,
    'Expected an age post-quantum recipient',
  )
  // Its checksum and length too, so a damaged one never becomes the hub's for good (Day 16).
  .refine(recipientDecodes, 'The recipient is damaged');

const RECIPIENT_BYTES = 1216;

function recipientDecodes(recipient: string): boolean {
  try {
    const { prefix, words } = bech32.decode(recipient as `${string}1${string}`, false);
    return prefix === 'age1pq' && bech32.fromWords(words).length === RECIPIENT_BYTES;
  } catch {
    return false;
  }
}

/** The sealed recovery key as it travels: 73 bytes, base64url (98 characters). */
export const sealedRecoveryKeySchema = z
  .string()
  .length(Math.ceil((SEALED_BYTES * 4) / 3))
  .regex(/^[A-Za-z0-9_-]+$/);

/** The transfer key as it travels after `#`: 32 bytes, base64url. */
export const transferKeySchema = z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);

export function newTransferKey(random: Random = randomBytes): string {
  return toBase64Url(random(KEY_BYTES));
}

function keyFor(transferKey: string, serverId: string): Uint8Array | null {
  const raw = fromBase64Url(transferKey);
  if (!raw || raw.length !== KEY_BYTES) return null;
  return hkdf(sha256, raw, undefined, encodeFields([LABEL, serverId]), KEY_BYTES);
}

/** Seals the recovery key's 32 bytes for one pairing with this hub. */
export function sealRecoveryKey(
  secret: Uint8Array,
  transferKey: string,
  serverId: string,
  random: Random = randomBytes,
): string {
  const key = keyFor(transferKey, serverId);
  if (!key || secret.length !== SECRET_BYTES) throw new Error('invalid transfer input');
  const nonce = random(NONCE_BYTES);
  const sealed = xchacha20poly1305(key, nonce, encodeFields([LABEL, serverId])).encrypt(secret);
  return toBase64Url(concatBytes(Uint8Array.of(VERSION), nonce, sealed));
}

/** The recovery key's 32 bytes, or `null` if this isn't the copy sealed for this transfer key. */
export function openRecoveryKey(
  sealed: string,
  transferKey: string,
  serverId: string,
): Uint8Array | null {
  const key = keyFor(transferKey, serverId);
  const bytes = fromBase64Url(sealed);
  if (!key || !bytes || bytes.length !== SEALED_BYTES || bytes[0] !== VERSION) return null;
  const nonce = bytes.subarray(1, 1 + NONCE_BYTES);
  try {
    return xchacha20poly1305(key, nonce, encodeFields([LABEL, serverId])).decrypt(
      bytes.subarray(1 + NONCE_BYTES),
    );
  } catch {
    // A changed byte, another hub, or another transfer key: the caller asks for the key instead.
    return null;
  }
}
