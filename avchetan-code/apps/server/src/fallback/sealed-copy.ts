import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { open, readFile, rm } from 'node:fs/promises';
import { AppError } from '@avchetan/shared';
import { renameSoon } from '../hub-data/folder';

/**
 * The server device's copy as one encrypted file (ADR-0045): a mark with the format's version, a
 * random nonce, the database encrypted with AES-256-GCM, and its tag. A changed or cut file, or
 * one from another hub's key, doesn't open.
 */
const MARK = Buffer.from('AVCOPY01');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** Encrypted and written piece by piece, so the hub answers in between. */
const PIECE = 1024 * 1024;

/**
 * Gives a large buffer's memory back at once. Left to the garbage collector, a hub that has little
 * to do would hold it for a long time.
 */
export function release(bytes: Uint8Array): void {
  (bytes.buffer as ArrayBuffer).transfer(0);
}

/** Replaces the file whole: a crash leaves the one before. */
export async function saveSealed(path: string, key: Uint8Array, plain: Uint8Array): Promise<void> {
  const partial = `${path}.partial`;
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(MARK);
  try {
    const file = await open(partial, 'w', 0o600);
    try {
      await file.writeFile(Buffer.concat([MARK, nonce]));
      for (let at = 0; at < plain.length; at += PIECE) {
        await file.writeFile(cipher.update(plain.subarray(at, at + PIECE)));
      }
      cipher.final();
      await file.writeFile(cipher.getAuthTag());
      await file.sync();
    } finally {
      await file.close();
    }
    await renameSoon(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

/** The database's bytes, or null when there is no file yet. The caller releases them. */
export async function readSealed(path: string, key: Uint8Array): Promise<Uint8Array | null> {
  const stored = await readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!stored) return null;
  const start = MARK.length + NONCE_BYTES;
  const end = stored.length - TAG_BYTES;
  if (end < start || !stored.subarray(0, MARK.length).equals(MARK)) {
    throw new AppError('internal', 'Not a saved copy');
  }
  const nonce = stored.subarray(MARK.length, start);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES })
    .setAAD(MARK)
    .setAuthTag(stored.subarray(end));
  // In place: a second buffer of this size would double what a start needs.
  const body = stored.subarray(start, end);
  for (let at = 0; at < body.length; at += PIECE) {
    body.set(decipher.update(body.subarray(at, at + PIECE)), at);
  }
  decipher.final();
  return body;
}
