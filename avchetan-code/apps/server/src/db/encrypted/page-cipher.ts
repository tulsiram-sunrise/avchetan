import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/** Postgres' own page size, so one database page stays one write to the disk. */
export const PAGE = 8192;
/** The least a disk writes whole. */
export const SECTOR = 512;
/** AES-256-XTS takes two 32-byte keys. */
export const DATA_KEY_BYTES = 64;
export const FILE_ID_BYTES = 10;
export const KEY_CHECK_BYTES = 16;

const ZEROS = Buffer.alloc(SECTOR);

/**
 * Encrypts a hub's files page by page with AES-256-XTS (ADR-0045). A page keeps its size, and
 * each 16 bytes depend only on the key, their place and their own content. So a page that a power
 * cut left half old, half new reads as half old, half new, which Postgres repairs from its log.
 */
export class PageCipher {
  readonly #key: Buffer;

  constructor(key: Uint8Array) {
    if (key.length !== DATA_KEY_BYTES) throw new RangeError('the data key must be 64 bytes');
    this.#key = Buffer.from(key);
  }

  newFileId(): Buffer {
    return randomBytes(FILE_ID_BYTES);
  }

  /** Kept in each file's header, to tell a wrong key from a damaged file. */
  keyCheck(fileId: Uint8Array): Buffer {
    const mac = createHmac('sha256', this.#key).update('avchetan hub file').update(fileId);
    return mac.digest().subarray(0, KEY_CHECK_BYTES);
  }

  encrypt(fileId: Uint8Array, page: number, plain: Uint8Array): Buffer {
    const cipher = createCipheriv('aes-256-xts', this.#key, tweak(fileId, page));
    return cipher.update(plain);
  }

  /** Sectors of zeros are ones the file grew by but nothing was written to: they read as zeros. */
  decrypt(fileId: Uint8Array, page: number, stored: Uint8Array): Buffer {
    const decipher = createDecipheriv('aes-256-xts', this.#key, tweak(fileId, page));
    const plain = decipher.update(stored);
    for (let at = 0; at < PAGE; at += SECTOR) {
      if (stored[at] === 0 && ZEROS.equals(stored.subarray(at, at + SECTOR))) {
        plain.fill(0, at, at + SECTOR);
      }
    }
    return plain;
  }
}

/** The file's ID and the page's number: no two pages of a hub share one. */
function tweak(fileId: Uint8Array, page: number): Buffer {
  const iv = Buffer.alloc(16);
  iv.set(fileId, 0);
  iv.writeUIntBE(page, FILE_ID_BYTES, 6);
  return iv;
}
