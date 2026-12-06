import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { toBase64Url } from './base64url';
import { encodeFields, KEY_BYTES, publicKeyOf, sharedSecret } from './envelope';
import { proofMatches } from './hub-key-proof';

/**
 * Pairing again with a code (ADR-0035, added on v0.6.0 Day 16): a device the hub already knows,
 * paired and not removed, may replace its key only by proving it holds the old one. Without this
 * anyone holding a fresh pairing code could pair under another device's ID and take its place.
 * The proof is HKDF over the X25519 secret the old key shares with the hub's key, bound to the
 * server, the device and the new public key, so it can't be replayed for another key.
 */

const LABEL = 'avchetan/2 pair-again';

function proofFrom(
  shared: Uint8Array,
  ids: { serverId: string; deviceId: string },
  newPublic: Uint8Array,
  hubPublic: Uint8Array,
): string {
  const info = encodeFields([LABEL, ids.serverId, ids.deviceId, newPublic, hubPublic]);
  return toBase64Url(hkdf(sha256, shared, utf8ToBytes(LABEL), info, KEY_BYTES));
}

/** The device's proof, made with the key it was paired with until now. */
export function pairAgainProof(
  oldSecret: Uint8Array,
  hubPublic: Uint8Array,
  ids: { serverId: string; deviceId: string },
  newPublic: Uint8Array,
): string | null {
  const shared = sharedSecret(oldSecret, hubPublic);
  return shared && proofFrom(shared, ids, newPublic, hubPublic);
}

/** The hub's check, with the device's old public key from its devices table. */
export function pairAgainProofMatches(
  hubSecret: Uint8Array,
  oldPublic: Uint8Array,
  ids: { serverId: string; deviceId: string },
  newPublic: Uint8Array,
  proof: string,
): boolean {
  const shared = sharedSecret(hubSecret, oldPublic);
  if (!shared) return false;
  return proofMatches(proof, proofFrom(shared, ids, newPublic, publicKeyOf(hubSecret)));
}
