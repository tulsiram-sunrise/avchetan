import { x25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fromBase64Url, toBase64Url } from './base64url';
import {
  decodeKey,
  deviceSession,
  encodeFields,
  encodeKey,
  hubSession,
  newKeyPair,
  openReply,
  openRequest,
  publicKeyOf,
  publicKeySchema,
  type RequestMeta,
  type SessionKeys,
  sealReply,
  sealRequest,
} from './envelope';
import { hubKeyProof, hubKeyProofMatches, newHealthChallenge } from './hub-key-proof';

// RFC 7748 §6.1: Alice plays the hub, Bob the device.
const HUB_SECRET = hexToBytes('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
const HUB_PUBLIC = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a';
const DEVICE_SECRET = hexToBytes(
  '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb',
);
const DEVICE_PUBLIC = 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f';
const SHARED = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742';

const IDS = {
  serverId: '0193a6b0-0000-7000-8000-000000000001',
  deviceId: '0193a6b0-0000-7000-8000-000000000002',
};
const META: RequestMeta = {
  deviceId: IDS.deviceId,
  sentAt: '2026-11-29T10:00:00.000Z',
  requestId: '0193a6b0-0000-7000-8000-000000000003',
  method: 'POST',
  path: '/v2/sync/push',
};
const FIXED_NONCE = () => hexToBytes('000102030405060708090a0b0c0d0e0f1011121314151617');
const BODY = utf8ToBytes('{"changes":[]}');

function sessions(): { device: SessionKeys; hub: SessionKeys } {
  const device = deviceSession(DEVICE_SECRET, hexToBytes(HUB_PUBLIC), IDS);
  const hub = hubSession(HUB_SECRET, hexToBytes(DEVICE_PUBLIC), IDS);
  if (!device || !hub) throw new Error('test keys are valid');
  return { device, hub };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('known answers', () => {
  it('starts from RFC 7748 keys', () => {
    expect(bytesToHex(publicKeyOf(HUB_SECRET))).toBe(HUB_PUBLIC);
    expect(bytesToHex(publicKeyOf(DEVICE_SECRET))).toBe(DEVICE_PUBLIC);
    expect(bytesToHex(x25519.getSharedSecret(HUB_SECRET, hexToBytes(DEVICE_PUBLIC)))).toBe(SHARED);
  });

  it('derives the same session keys on both sides', () => {
    const { device, hub } = sessions();
    expect(bytesToHex(device.request)).toBe(bytesToHex(hub.request));
    expect(bytesToHex(device.reply)).toBe(bytesToHex(hub.reply));
    expect(bytesToHex(device.request)).toBe(
      '830615d3334c80d01ce5378679e0fd498cbfe02ae127e4a15a13dded01dc7162',
    );
    expect(bytesToHex(device.reply)).toBe(
      '32726a903bc4ebc0cb224159cde674798635059cf3fc9732d7f6f5f7de0b50e3',
    );
  });

  it('seals a request and a reply to fixed bytes', () => {
    const { device } = sessions();
    expect(bytesToHex(sealRequest(device, META, BODY, FIXED_NONCE))).toBe(
      '02000102030405060708090a0b0c0d0e0f10111213141516173b701a605c31c8bc9f83f55abff51267939e350e8f58ad87441fbf3f3643',
    );
    const frame = { requestId: META.requestId, index: 0, final: true };
    expect(bytesToHex(sealReply(device, frame, BODY, FIXED_NONCE))).toBe(
      '0201000102030405060708090a0b0c0d0e0f101112131415161769ddefbaddf5f8dba673f5f79a6492152b48328ee2d97da3c402cfebb2bd',
    );
  });

  it('encodes fields with their lengths', () => {
    expect(bytesToHex(encodeFields(['ab', Uint8Array.of(255)]))).toBe(
      '000000026162' + '00000001ff',
    );
  });
});

describe('requests', () => {
  it('round-trips from device to hub', () => {
    const { device, hub } = sessions();
    const opened = openRequest(hub, META, sealRequest(device, META, BODY));
    expect(opened).toEqual({ ok: true, value: BODY });
  });

  it('uses a new nonce each time', () => {
    const { device } = sessions();
    expect(sealRequest(device, META, BODY)).not.toEqual(sealRequest(device, META, BODY));
  });

  it('refuses any changed byte', () => {
    const { device, hub } = sessions();
    const sealed = sealRequest(device, META, BODY);
    for (let index = 1; index < sealed.length; index += 1) {
      const tampered = sealed.slice();
      tampered[index] = (tampered[index] ?? 0) ^ 1;
      expect(openRequest(hub, META, tampered)).toEqual({ ok: false, error: 'forged' });
    }
  });

  it.each([
    ['device', { deviceId: '0193a6b0-0000-7000-8000-000000000009' }],
    ['time', { sentAt: '2026-11-29T10:00:00.001Z' }],
    ['request ID', { requestId: '0193a6b0-0000-7000-8000-000000000004' }],
    ['method', { method: 'GET' }],
    ['path', { path: '/v2/sync/pull' }],
  ])('refuses a changed %s header', (_name, change) => {
    const { device, hub } = sessions();
    const sealed = sealRequest(device, META, BODY);
    expect(openRequest(hub, { ...META, ...change }, sealed)).toEqual({
      ok: false,
      error: 'forged',
    });
  });

  it("refuses another device's key", () => {
    const other = newKeyPair();
    const { hub } = sessions();
    const stranger = deviceSession(other.secretKey, hexToBytes(HUB_PUBLIC), IDS);
    if (!stranger) throw new Error('valid key');
    expect(openRequest(hub, META, sealRequest(stranger, META, BODY))).toEqual({
      ok: false,
      error: 'forged',
    });
  });

  it('refuses a key derived for another server or device ID', () => {
    const { device } = sessions();
    const otherServer = hubSession(HUB_SECRET, hexToBytes(DEVICE_PUBLIC), {
      ...IDS,
      serverId: '0193a6b0-0000-7000-8000-00000000000f',
    });
    if (!otherServer) throw new Error('valid key');
    expect(openRequest(otherServer, META, sealRequest(device, META, BODY)).ok).toBe(false);
  });

  it('refuses a reply passed off as a request', () => {
    const { device, hub } = sessions();
    const reply = sealReply(hub, { requestId: META.requestId, index: 0, final: true }, BODY);
    expect(openRequest(hub, META, reply).ok).toBe(false);
    expect(openRequest(device, META, reply).ok).toBe(false);
  });

  it.each([
    ['empty', new Uint8Array(0)],
    ['too short', new Uint8Array(40).fill(2)],
    ['wrong version', Uint8Array.of(1, ...new Uint8Array(60))],
  ])('calls a %s body malformed', (_name, body) => {
    const { hub } = sessions();
    expect(openRequest(hub, META, body)).toEqual({ ok: false, error: 'malformed' });
  });
});

describe('replies', () => {
  const frame = (index: number) => ({ requestId: META.requestId, index });

  it('round-trips a stream of frames from hub to device', () => {
    const { device, hub } = sessions();
    const sealed = [0, 1, 2].map((index) =>
      sealReply(hub, { ...frame(index), final: index === 2 }, utf8ToBytes(`part ${index}`)),
    );
    const opened = sealed.map((body, index) => openReply(device, frame(index), body));
    expect(opened.map((result) => result.ok && result.value.final)).toEqual([false, false, true]);
    expect(opened[1]).toEqual({
      ok: true,
      value: { plaintext: utf8ToBytes('part 1'), final: false },
    });
  });

  it('refuses a frame moved to another place or another request', () => {
    const { device, hub } = sessions();
    const sealed = sealReply(hub, { ...frame(1), final: false }, BODY);
    expect(openReply(device, frame(2), sealed).ok).toBe(false);
    expect(openReply(device, { ...frame(1), requestId: META.deviceId }, sealed).ok).toBe(false);
  });

  it('refuses a frame whose final flag was flipped', () => {
    const { device, hub } = sessions();
    const sealed = sealReply(hub, { ...frame(0), final: false }, BODY);
    sealed[1] = 1;
    expect(openReply(device, frame(0), sealed)).toEqual({ ok: false, error: 'forged' });
    sealed[1] = 7;
    expect(openReply(device, frame(0), sealed)).toEqual({ ok: false, error: 'malformed' });
  });

  it("refuses a device's own request passed back as a reply", () => {
    const { device } = sessions();
    expect(openReply(device, frame(0), sealRequest(device, META, BODY)).ok).toBe(false);
  });
});

describe('keys', () => {
  it('encodes a key in 43 base64url characters and back', () => {
    const key = hexToBytes(HUB_PUBLIC);
    const text = encodeKey(key);
    expect(text).toHaveLength(43);
    expect(publicKeySchema.safeParse(text).success).toBe(true);
    expect(decodeKey(text)).toEqual(key);
  });

  it.each([
    ['too short', 'AAAA'],
    ['padded', `${'A'.repeat(43)}=`],
    ['non-canonical last character', `${'A'.repeat(42)}B`],
    ['standard base64', `${'+'.repeat(42)}A`],
  ])('refuses a %s key', (_name, text) => {
    expect(decodeKey(text)).toBeNull();
    expect(publicKeySchema.safeParse(text).success).toBe(false);
  });

  it('refuses a low-order public key', () => {
    expect(deviceSession(DEVICE_SECRET, new Uint8Array(32), IDS)).toBeNull();
    expect(hubSession(HUB_SECRET, Uint8Array.of(1, ...new Uint8Array(31)), IDS)).toBeNull();
  });
});

describe('base64url', () => {
  it.each([0, 1, 2, 3, 4, 31, 32, 33, 100])('round-trips %i bytes', (length) => {
    const bytes = Uint8Array.from({ length }, (_, index) => (index * 37 + 11) & 255);
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
  });

  it('matches the RFC 4648 examples', () => {
    expect(toBase64Url(utf8ToBytes('foobar'))).toBe('Zm9vYmFy');
    expect(toBase64Url(utf8ToBytes('fooba'))).toBe('Zm9vYmE');
    expect(toBase64Url(Uint8Array.of(0xfb, 0xff))).toBe('-_8');
  });
});

describe('the hub proves its key', () => {
  it('passes for the real hub and fails for any other', () => {
    const challenge = newHealthChallenge();
    const proof = hubKeyProof(HUB_SECRET, IDS.serverId, challenge.challenge);
    if (!proof) throw new Error('valid challenge');
    const hubKey = hexToBytes(HUB_PUBLIC);
    expect(hubKeyProofMatches(challenge, hubKey, IDS.serverId, proof)).toBe(true);
    const impostor = hubKeyProof(newKeyPair().secretKey, IDS.serverId, challenge.challenge);
    expect(impostor && hubKeyProofMatches(challenge, hubKey, IDS.serverId, impostor)).toBe(false);
    expect(hubKeyProofMatches(challenge, hubKey, IDS.deviceId, proof)).toBe(false);
    expect(hubKeyProofMatches(newHealthChallenge(), hubKey, IDS.serverId, proof)).toBe(false);
    expect(hubKeyProofMatches(challenge, hubKey, IDS.serverId, 'not-a-proof')).toBe(false);
  });

  it('answers a challenge that is not a usable key without a proof', () => {
    expect(hubKeyProof(HUB_SECRET, IDS.serverId, 'short')).toBeNull();
    expect(hubKeyProof(HUB_SECRET, IDS.serverId, encodeKey(new Uint8Array(32)))).toBeNull();
  });
});

describe('without WebCrypto (Hermes on the phone)', () => {
  it('makes keys, seals and opens with only getRandomValues', () => {
    const nodeRandom = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    const getRandomValues = <T extends ArrayBufferView>(array: T): T => {
      nodeRandom(array as unknown as Uint8Array<ArrayBuffer>);
      return array;
    };
    vi.stubGlobal('crypto', { getRandomValues });
    expect(globalThis.crypto.subtle).toBeUndefined();
    const hub = newKeyPair();
    const phone = newKeyPair();
    const phoneKeys = deviceSession(phone.secretKey, hub.publicKey, IDS);
    const hubKeys = hubSession(hub.secretKey, phone.publicKey, IDS);
    if (!phoneKeys || !hubKeys) throw new Error('valid keys');
    expect(openRequest(hubKeys, META, sealRequest(phoneKeys, META, BODY))).toEqual({
      ok: true,
      value: BODY,
    });
    const challenge = newHealthChallenge();
    const proof = hubKeyProof(hub.secretKey, IDS.serverId, challenge.challenge) ?? '';
    expect(hubKeyProofMatches(challenge, hub.publicKey, IDS.serverId, proof)).toBe(true);
  });
});

describe('the reply’s status (Day 16 security review)', () => {
  it('is bound in, so a refusal can’t be passed off as a success or the other way round', () => {
    const { device, hub } = sessions();
    const sealed = sealReply(
      hub,
      { requestId: META.requestId, index: 0, final: true, status: 409 },
      BODY,
    );

    expect(openReply(device, { requestId: META.requestId, index: 0, status: 409 }, sealed).ok).toBe(
      true,
    );
    expect(openReply(device, { requestId: META.requestId, index: 0, status: 200 }, sealed).ok).toBe(
      false,
    );
  });
});
