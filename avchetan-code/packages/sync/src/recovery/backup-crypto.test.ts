import { Decrypter, Encrypter } from 'age-encryption';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptBackup, encryptBackup, isAgeFile } from './backup-crypto';
import { newRecoveryKey, recoveryRecipientOf } from './recovery-key';

/** Made-up content larger than one 64 KiB age chunk, so more than one chunk is checked. */
const PLAIN = new Uint8Array(150_000).map((_, index) => (index * 31) % 251);

function flipByte(file: Uint8Array, index: number): Uint8Array {
  const copy = file.slice();
  copy[index] = (copy[index] ?? 0) ^ 1;
  return copy;
}

const STANZA_LINE = /^-> (\S+)/gm;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('encrypted backups', () => {
  it('makes age files with one post-quantum stanza, which age opens with the key', async () => {
    const key = newRecoveryKey();
    const { file } = await encryptBackup(PLAIN, recoveryRecipientOf(key));
    const header = new TextDecoder().decode(file.subarray(0, 3000)).split('\n---')[0] ?? '';
    const decrypter = new Decrypter();
    decrypter.addIdentity(key);

    expect(isAgeFile(file)).toBe(true);
    expect([...header.matchAll(STANZA_LINE)].map((match) => match[1])).toEqual(['mlkem768x25519']);
    expect(await decrypter.decrypt(file)).toEqual(PLAIN);
  });

  it('opens age files the age package made', async () => {
    const key = newRecoveryKey();
    const encrypter = new Encrypter();
    encrypter.addRecipient(recoveryRecipientOf(key));
    const file = await encrypter.encrypt(PLAIN);

    expect(await decryptBackup(file, [key])).toEqual(PLAIN);
  });

  it('opens with an older key the device still holds', async () => {
    const older = newRecoveryKey();
    const { file } = await encryptBackup(PLAIN, recoveryRecipientOf(older));

    expect(await decryptBackup(file, [newRecoveryKey(), older])).toEqual(PLAIN);
  });

  it('says backup_key_wrong when none of the keys opens it', async () => {
    const { file } = await encryptBackup(PLAIN, recoveryRecipientOf(newRecoveryKey()));

    await expect(decryptBackup(file, [newRecoveryKey()])).rejects.toMatchObject({
      code: 'backup_key_wrong',
    });
  });

  it('says backup_unreadable for a damaged file or a plain one', async () => {
    const key = newRecoveryKey();
    const { file } = await encryptBackup(PLAIN, recoveryRecipientOf(key));

    await expect(decryptBackup(flipByte(file, file.length - 10), [key])).rejects.toMatchObject({
      code: 'backup_unreadable',
    });
    await expect(decryptBackup(PLAIN, [key])).rejects.toMatchObject({
      code: 'backup_unreadable',
    });
    expect(isAgeFile(PLAIN)).toBe(false);
  });

  it('reopens what it wrote without the recovery key, and notices damage', async () => {
    const backup = await encryptBackup(PLAIN, recoveryRecipientOf(newRecoveryKey()));

    expect(await backup.reopen(backup.file)).toEqual(PLAIN);
    await expect(backup.reopen(flipByte(backup.file, backup.file.length - 10))).rejects.toThrow();
    await expect(backup.reopen(backup.file.subarray(0, 70_000))).rejects.toThrow();
  });

  it('works without WebCrypto (Hermes on the phone)', async () => {
    const nodeRandom = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    const getRandomValues = <T extends ArrayBufferView>(array: T): T => {
      nodeRandom(array as unknown as Uint8Array<ArrayBuffer>);
      return array;
    };
    vi.stubGlobal('crypto', { getRandomValues });
    expect(globalThis.crypto.subtle).toBeUndefined();
    const key = newRecoveryKey();

    const backup = await encryptBackup(PLAIN, recoveryRecipientOf(key));

    expect(await decryptBackup(backup.file, [key])).toEqual(PLAIN);
    expect(await backup.reopen(backup.file)).toEqual(PLAIN);
  });

  it("doesn't need a Response that reads streams (React Native's can't)", async () => {
    // React Native's fetch polyfill turns a body it doesn't know into text: a stream becomes
    // "[object ReadableStream]". Found on the v0.6.0 test build: every phone backup failed its check.
    class ReactNativeResponse {
      private readonly text: string;
      constructor(body: unknown) {
        this.text = body instanceof Uint8Array ? new TextDecoder().decode(body) : String(body);
      }
      async arrayBuffer(): Promise<ArrayBuffer> {
        return new TextEncoder().encode(this.text).buffer as ArrayBuffer;
      }
    }
    vi.stubGlobal('Response', ReactNativeResponse);
    const key = newRecoveryKey();

    const backup = await encryptBackup(PLAIN, recoveryRecipientOf(key));

    expect(isAgeFile(backup.file)).toBe(true);
    expect(await decryptBackup(backup.file, [key])).toEqual(PLAIN);
    expect(await backup.reopen(backup.file)).toEqual(PLAIN);
  });
});
