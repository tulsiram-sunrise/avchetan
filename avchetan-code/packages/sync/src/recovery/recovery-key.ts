import { ValidationError } from '@avchetan/shared';
import { randomBytes } from '@noble/hashes/utils.js';
import { MLKEM768X25519 } from '@noble/post-quantum/hybrid.js';
import { bech32 } from '@scure/base';

/**
 * The recovery key (ADR-0036, security spec §8): one random key for all of a person's devices,
 * shown once. It is an age hybrid post-quantum identity (ML-KEM-768 + X25519,
 * https://age-encryption.org/v1, age 1.3 and later), so backups kept for years stay closed to a
 * future quantum computer, and the free `age` tool opens them as well as Avchetan.
 *
 * The secret is a 32-byte seed; its public half (`age1pq1…`, about 2,000 characters) is derived
 * from it with `@noble/post-quantum`, as the `age-encryption` package does. Tests check both
 * give the same recipient.
 */

const SECRET_PREFIX = 'AGE-SECRET-KEY-PQ-';
/** The key as age writes it: the prefix, `1`, then 58 bech32 characters (52 data, 6 checksum). */
const KEY_PATTERN = /^AGE-SECRET-KEY-PQ-1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{58}$/;
const KEY_HEAD = `${SECRET_PREFIX}1`;
/** The characters after `AGE-SECRET-KEY-PQ-1`, which the screen shows in groups. */
const BODY_LENGTH = 58;
const GROUP = 5;
const RECIPIENT_PREFIX = 'age1pq';

/** A recovery key in its one canonical form (upper case, no spaces). */
export type RecoveryKey = string & { readonly __recoveryKey: unique symbol };

function seedOf(key: string): Uint8Array {
  const decoded = bech32.decodeToBytes(key.toLowerCase());
  if (decoded.prefix !== SECRET_PREFIX.toLowerCase() || decoded.bytes.length !== 32) {
    throw new Error('not an age post-quantum identity');
  }
  return decoded.bytes;
}

/** A new random recovery key. */
export function newRecoveryKey(random: (length: number) => Uint8Array = randomBytes): RecoveryKey {
  return bech32.encodeFromBytes(SECRET_PREFIX, random(32)).toUpperCase() as RecoveryKey;
}

/**
 * Reads a recovery key typed, pasted or read from its file: with or without spaces and the
 * `AGE-SECRET-KEY-PQ-1` start, any case, comment lines (`# …`) skipped. The checksum catches a
 * mistyped character.
 */
export function parseRecoveryKey(text: string): RecoveryKey {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  let key = lines.join('').replace(/\s+/g, '').toUpperCase();
  if (!key.startsWith(SECRET_PREFIX) && key.length === BODY_LENGTH) key = `${KEY_HEAD}${key}`;
  if (KEY_PATTERN.test(key)) {
    try {
      seedOf(key);
      return key as RecoveryKey;
    } catch {
      // A wrong character fails the checksum: the same answer as any other wrong key.
    }
  }
  throw new ValidationError(
    'recovery_key_invalid',
    "That isn't a recovery key. Check each character, or paste it from the file you saved",
  );
}

/** The public half (`age1pq1…`) of a recovery key. */
export function recoveryRecipientOf(key: RecoveryKey): string {
  const publicKey = MLKEM768X25519.getPublicKey(seedOf(key));
  // Too long for bech32's usual 90-character limit, which age lifts for these recipients.
  return bech32.encode(RECIPIENT_PREFIX, bech32.toWords(publicKey), false);
}

/** The key's 32 secret bytes, to carry it sealed to a new device. */
export function recoveryKeyBytes(key: RecoveryKey): Uint8Array {
  return seedOf(key);
}

export function recoveryKeyFromBytes(bytes: Uint8Array): RecoveryKey {
  if (bytes.length !== 32) throw new Error('a recovery key is 32 bytes');
  return bech32.encodeFromBytes(SECRET_PREFIX, bytes).toUpperCase() as RecoveryKey;
}

/**
 * The key as the screen shows it: `AGE-SECRET-KEY-PQ-1` and then groups of five, easier to read and
 * copy by hand. `parseRecoveryKey` reads it back.
 */
export function groupRecoveryKey(key: RecoveryKey): { head: string; groups: string[] } {
  const body = key.slice(KEY_HEAD.length);
  const groups: string[] = [];
  for (let index = 0; index < body.length; index += GROUP) {
    groups.push(body.slice(index, index + GROUP));
  }
  return { head: KEY_HEAD, groups };
}

/**
 * The text of the saved file: an age identity file (comments, then the key), so
 * `age -d -i <file> backup.age` opens a backup without Avchetan.
 */
export function recoveryKeyFileText(key: RecoveryKey, createdOn: string): string {
  return [
    '# Avchetan recovery key. Keep it somewhere safe, away from this device.',
    '# Anyone with this key can open your encrypted backups and exports.',
    `# Saved: ${createdOn}`,
    `# Public key: ${recoveryRecipientOf(key)}`,
    key,
    '',
  ].join('\n');
}
