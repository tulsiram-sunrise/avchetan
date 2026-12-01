import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { fromBase64Url, toBase64Url } from './base64url';
import {
  decodeKey,
  encodeFields,
  encodeKey,
  KEY_BYTES,
  type Random,
  sharedSecret,
} from './envelope';

/**
 * Protocol 2's health proof (ADR-0035), replacing ADR-0033's token HMAC: the hub proves it holds
 * the private half of the public key the device got in the pairing QR. The challenge is a fresh
 * X25519 public key from the device; the proof is HKDF over the X25519 secret it shares with the
 * hub's key, bound to the server ID and the challenge. Only the real hub (or the device that made
 * the challenge) can compute it, and `/v2/health` stays open to devices that aren't signed in.
 */

const LABEL = 'avchetan/2 hub-proof';

export type HealthChallenge = {
  /** Sent as `?challenge=`: the ephemeral public key, base64url. */
  challenge: string;
  /** Kept by the device only until the answer is checked. */
  secretKey: Uint8Array;
};

export function newHealthChallenge(random: Random = randomBytes): HealthChallenge {
  const secretKey = random(KEY_BYTES);
  return { challenge: encodeKey(x25519.getPublicKey(secretKey)), secretKey };
}

function proofFrom(
  shared: Uint8Array,
  serverId: string,
  challenge: string,
  hubPublic: Uint8Array,
): string {
  const info = encodeFields([LABEL, serverId, challenge, hubPublic]);
  return toBase64Url(hkdf(sha256, shared, utf8ToBytes(LABEL), info, KEY_BYTES));
}

/** The hub's answer; `null` when the challenge isn't a usable key (answer without a proof). */
export function hubKeyProof(
  hubSecret: Uint8Array,
  serverId: string,
  challenge: string,
): string | null {
  const challengeKey = decodeKey(challenge);
  const shared = challengeKey && sharedSecret(hubSecret, challengeKey);
  return shared && proofFrom(shared, serverId, challenge, x25519.getPublicKey(hubSecret));
}

/** The device's check against the hub key it was paired with. */
export function hubKeyProofMatches(
  challenge: HealthChallenge,
  hubPublic: Uint8Array,
  serverId: string,
  proof: string,
): boolean {
  if (fromBase64Url(proof)?.length !== KEY_BYTES) return false;
  const shared = sharedSecret(challenge.secretKey, hubPublic);
  return (
    shared !== null &&
    proofMatches(proof, proofFrom(shared, serverId, challenge.challenge, hubPublic))
  );
}

/** Compares in time that doesn't depend on where the first difference is. */
export function proofMatches(given: string, wanted: string): boolean {
  if (given.length !== wanted.length) return false;
  let difference = 0;
  for (let index = 0; index < wanted.length; index += 1) {
    difference |= given.charCodeAt(index) ^ wanted.charCodeAt(index);
  }
  return difference === 0;
}
