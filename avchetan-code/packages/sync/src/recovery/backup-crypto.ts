import { ValidationError } from '@avchetan/shared';
import { Decrypter, Encrypter } from 'age-encryption';
import type { RecoveryKey } from './recovery-key';

/**
 * Backups encrypted to the recovery key (security spec §10, ADR-0036): age files
 * (https://age-encryption.org/v1) to its hybrid post-quantum recipient, so the free `age` tool
 * (1.3 and later) opens them too. The `age-encryption` package does all of it; its post-quantum
 * recipient uses only `@noble` code, so it runs on Hermes, where WebCrypto is missing (the phone
 * still needs web streams, polyfilled in apps/mobile).
 */

/** Every age file starts with this line. */
const AGE_HEADER = new TextEncoder().encode('age-encryption.org/v1\n');

/** Whether `file` is an age file (a backup made from v0.6.0 on), not a plain one. */
export function isAgeFile(file: Uint8Array): boolean {
  return (
    file.length >= AGE_HEADER.length && AGE_HEADER.every((byte, index) => file[index] === byte)
  );
}

export type EncryptedBackup = {
  file: Uint8Array;
  /**
   * Opens `file` as read back from disk with the file's own one-time key, which only this object
   * holds: checks the header MAC and every payload chunk without the recovery key, so a hub that
   * keeps only the public half can check its backups too.
   */
  reopen: (file: Uint8Array) => Promise<Uint8Array>;
};

/**
 * age-encryption reads a whole result with `new Response(stream).arrayBuffer()`, which React
 * Native's `Response` can't do (it turns the stream into the text "[object ReadableStream]").
 * So every call here gives it a stream and reads the stream it returns, chunk by chunk.
 */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  const all = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return all;
}

async function decryptWith(decrypter: Decrypter, file: Uint8Array): Promise<Uint8Array> {
  return await bytesOf(await decrypter.decrypt(streamOf(file)));
}

/** Encrypts `plain` to the recovery key's public half (`age1pq1…`). */
export async function encryptBackup(
  plain: Uint8Array,
  recipient: string,
): Promise<EncryptedBackup> {
  let fileKey: Uint8Array | null = null;
  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient);
  // Only notes the file key, to reopen the file below; it adds nothing to the file.
  encrypter.addRecipient({
    wrapFileKey(key: Uint8Array) {
      fileKey = key.slice();
      return [];
    },
  });
  const file = await bytesOf(await encrypter.encrypt(streamOf(plain)));
  return {
    file,
    reopen: async (written) => {
      const decrypter = new Decrypter();
      decrypter.addIdentity({ unwrapFileKey: () => fileKey });
      return await decryptWith(decrypter, written);
    },
  };
}

/**
 * Decrypts a backup with any of `keys` (this device's key and the ones it held before).
 * `backup_key_wrong` when none opens it; `backup_unreadable` when the file is damaged.
 */
export async function decryptBackup(file: Uint8Array, keys: RecoveryKey[]): Promise<Uint8Array> {
  if (!isAgeFile(file)) {
    throw new ValidationError('backup_unreadable', 'Not an encrypted backup');
  }
  const decrypter = new Decrypter();
  for (const key of keys) decrypter.addIdentity(key);
  try {
    return await decryptWith(decrypter, file);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('no identity matched')) {
      throw new ValidationError('backup_key_wrong', 'None of your recovery keys opens this backup');
    }
    throw new ValidationError('backup_unreadable', 'The backup file is damaged', { cause: error });
  }
}
