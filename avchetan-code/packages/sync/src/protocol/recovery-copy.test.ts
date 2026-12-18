import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from './base64url';
import { newKeyPair, publicKeyOf } from './envelope';
import { openRecoveryCopy, recoveryCopySchema, sealRecoveryCopy } from './recovery-copy';

const SERVER = '0192a000-0000-7000-8000-0000000000aa';
const DEVICE = '0192a000-0000-7000-8000-0000000000d1';
const OTHER = '0192a000-0000-7000-8000-0000000000bb';
/** Made up: the shape of an age recipient is all the copy needs (it is bound, not parsed). */
const RECIPIENT = `age1pq1${'q'.repeat(1952)}`;
const IDS = { serverId: SERVER, deviceId: DEVICE, recipient: RECIPIENT };
/** The new key's 32 bytes, 0…31. */
const SECRET = Uint8Array.from({ length: 32 }, (_, index) => index);
/** The old key's 32 bytes, which every device holds and the hub doesn't: 64…95. */
const OLD = Uint8Array.from({ length: 32 }, (_, index) => 64 + index);

/** Fixed bytes so the known answer never changes: the ephemeral key is 1…32, the nonce 33…56. */
function fixedRandom() {
  let next = 1;
  return (length: number) => Uint8Array.from({ length }, () => next++ & 0xff);
}

const DEVICE_SECRET = Uint8Array.from({ length: 32 }, (_, index) => 0xa0 + index);
const DEVICE_PUBLIC = publicKeyOf(DEVICE_SECRET);

describe('a new recovery key sealed to one device (ADR-0037)', () => {
  it('matches the known answer, so its layout never changes by accident', () => {
    const copy = sealRecoveryCopy(SECRET, DEVICE_PUBLIC, IDS, OLD, fixedRandom());

    expect(toBase64Url(DEVICE_PUBLIC)).toBe(KNOWN.devicePublic);
    expect(copy).toBe(KNOWN.copy);
    expect(openRecoveryCopy(KNOWN.copy, DEVICE_SECRET, DEVICE_PUBLIC, IDS, OLD)).toEqual(SECRET);
  });

  it('is 137 bytes: version, ephemeral key, nonce, the sealed key and its tag, the proof', () => {
    const bytes = fromBase64Url(KNOWN.copy);

    expect(bytes?.length).toBe(137);
    expect(bytes?.[0]).toBe(1);
    const ephemeral = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
    expect(bytes?.subarray(1, 33)).toEqual(publicKeyOf(ephemeral));
    expect(bytes?.subarray(33, 57)).toEqual(Uint8Array.from({ length: 24 }, (_, i) => i + 33));
    expect(recoveryCopySchema.safeParse(KNOWN.copy).success).toBe(true);
  });

  it('opens with the device key it was sealed to', () => {
    const device = newKeyPair();
    const copy = sealRecoveryCopy(SECRET, device.publicKey, IDS, OLD);

    expect(openRecoveryCopy(copy, device.secretKey, device.publicKey, IDS, OLD)).toEqual(SECRET);
  });

  it('is new each time', () => {
    const device = newKeyPair();

    expect(sealRecoveryCopy(SECRET, device.publicKey, IDS, OLD)).not.toBe(
      sealRecoveryCopy(SECRET, device.publicKey, IDS, OLD),
    );
  });

  it('opens with nothing else: another device, hub, public half, or a changed byte', () => {
    const device = newKeyPair();
    const other = newKeyPair();
    const copy = sealRecoveryCopy(SECRET, device.publicKey, IDS, OLD);
    const open = (text: string, ids = IDS, key = device) =>
      openRecoveryCopy(text, key.secretKey, key.publicKey, ids, OLD);
    const changed = `${copy.slice(0, 60)}${copy[60] === 'A' ? 'B' : 'A'}${copy.slice(61)}`;
    const proofChanged = `${copy.slice(0, 170)}${copy[170] === 'A' ? 'B' : 'A'}${copy.slice(171)}`;

    expect(open(copy, IDS, other)).toBeNull();
    expect(open(copy, { ...IDS, serverId: OTHER })).toBeNull();
    expect(open(copy, { ...IDS, deviceId: OTHER })).toBeNull();
    expect(open(copy, { ...IDS, recipient: `age1pq1${'p'.repeat(1952)}` })).toBeNull();
    expect(open(changed)).toBeNull();
    expect(open(proofChanged)).toBeNull();
    expect(open(copy.slice(1))).toBeNull();
    expect(open('')).toBeNull();
  });

  it('is never opened if it wasn’t made with the key the device holds: the hub can’t make one', () => {
    const device = newKeyPair();
    // The hub knows every device's public key, but not the old recovery key.
    const guessed = Uint8Array.from({ length: 32 }, () => 7);
    const forged = sealRecoveryCopy(SECRET, device.publicKey, IDS, guessed);
    const genuine = sealRecoveryCopy(SECRET, device.publicKey, IDS, OLD);
    // The real proof on the hub's own sealed key doesn't help either: it covers the sealed part.
    const spliced = forged.slice(0, 140) + genuine.slice(140);

    expect(openRecoveryCopy(forged, device.secretKey, device.publicKey, IDS, OLD)).toBeNull();
    expect(openRecoveryCopy(spliced, device.secretKey, device.publicKey, IDS, OLD)).toBeNull();
    // A device still holding an older key than the one the copy proves can't check it either.
    expect(openRecoveryCopy(genuine, device.secretKey, device.publicKey, IDS, guessed)).toBeNull();
  });

  it('refuses a key of the wrong length or a low-order device key', () => {
    expect(() => sealRecoveryCopy(SECRET.slice(1), DEVICE_PUBLIC, IDS, OLD)).toThrow();
    expect(() => sealRecoveryCopy(SECRET, DEVICE_PUBLIC, IDS, OLD.slice(1))).toThrow();
    expect(() => sealRecoveryCopy(SECRET, new Uint8Array(32), IDS, OLD)).toThrow();
  });
});

const KNOWN = {
  devicePublic: 'YFpyXSpK3-6xop4X7dYhwbdZPujNvESsbEq24vgF0jw',
  copy: 'AQejfLwUIJPIt1XcGxDobLQmN0rRaqhT7QvfwLK4bRx8ISIjJCUmJygpKissLS4vMDEyMzQ1Njc4cNYs05jL3LXsKKruUjflnhITyUAoR5hXb4rqFFJt4tWjB1Bsi5R30pM4K3miRnkBN25xzrKEspilCdiZwwLvYXkPAxiufvfJ2moTrEDOaKE',
};
