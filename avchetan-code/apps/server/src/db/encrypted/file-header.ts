import { FILE_ID_BYTES, KEY_CHECK_BYTES, PAGE, type PageCipher, SECTOR } from './page-cipher';

/** Before the first page; 4 KB, so the pages stay aligned with the disk's own blocks. */
export const HEADER = 4096;

const MAGIC = Buffer.from('AVCHENC1');
const ID_AT = MAGIC.length;
const CHECK_AT = ID_AT + FILE_ID_BYTES;
const TAIL_AT = 64;

/**
 * Pages are stored whole, so a file that ends inside one says where: `length` bytes of `page`.
 * It counts only while that page is the file's last, so a new last page is announced before it is
 * written. A crash between the two can leave the file longer by zeros, never shorter.
 */
export type Tail = { page: number; length: number };
export const NO_TAIL: Tail = { page: 0, length: 0 };

export type FileHeader = { fileId: Buffer; tail: Tail };

export type HeaderRead =
  | { kind: 'ok'; header: FileHeader }
  /** Never reached the disk: only a file that wasn't flushed before a power cut has this. */
  | { kind: 'blank' }
  | { kind: 'wrong_key' }
  | { kind: 'not_encrypted' };

/**
 * The header's first sector, which holds all of it. Always written whole: a disk writes a sector
 * entirely or not at all, so a header is never found in part.
 */
export function headerSector(cipher: PageCipher, header: FileHeader): Buffer {
  const bytes = Buffer.alloc(SECTOR);
  MAGIC.copy(bytes);
  header.fileId.copy(bytes, ID_AT);
  cipher.keyCheck(header.fileId).copy(bytes, CHECK_AT);
  bytes.writeUIntBE(header.tail.page, TAIL_AT, 6);
  bytes.writeUInt16BE(header.tail.length, TAIL_AT + 6);
  return bytes;
}

export function readHeader(cipher: PageCipher, bytes: Buffer): HeaderRead {
  if (bytes.length < HEADER) {
    return bytes.every((byte) => byte === 0) ? { kind: 'blank' } : { kind: 'not_encrypted' };
  }
  if (!bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    return bytes.every((byte) => byte === 0) ? { kind: 'blank' } : { kind: 'not_encrypted' };
  }
  const fileId = Buffer.from(bytes.subarray(ID_AT, CHECK_AT));
  const check = bytes.subarray(CHECK_AT, CHECK_AT + KEY_CHECK_BYTES);
  if (!cipher.keyCheck(fileId).equals(check)) return { kind: 'wrong_key' };
  const page = bytes.readUIntBE(TAIL_AT, 6);
  const length = bytes.readUInt16BE(TAIL_AT + 6) % PAGE;
  return { kind: 'ok', header: { fileId, tail: { page, length } } };
}

/** The file's length as the database sees it. */
export function contentSize(diskSize: number, tail: Tail): number {
  const pages = Math.max(0, Math.floor((diskSize - HEADER) / PAGE));
  const endsInside = tail.length > 0 && tail.page === pages - 1;
  return endsInside ? tail.page * PAGE + tail.length : pages * PAGE;
}

export function tailFor(size: number): Tail {
  const length = size % PAGE;
  return length === 0 ? NO_TAIL : { page: (size - length) / PAGE, length };
}
