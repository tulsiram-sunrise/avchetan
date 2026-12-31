import type { Disk } from './disk';
import {
  contentSize,
  type FileHeader,
  HEADER,
  headerSector,
  NO_TAIL,
  readHeader,
  type Tail,
  tailFor,
} from './file-header';
import { PAGE, type PageCipher } from './page-cipher';

/** A file whose header is another key's, or not one of ours. */
export class UnreadableFileError extends Error {
  constructor(readonly reason: 'wrong_key' | 'not_encrypted') {
    super(`hub file unreadable: ${reason}`);
  }
}

const pageOf = (position: number) => Math.floor(position / PAGE);
const at = (page: number) => HEADER + page * PAGE;

/** One open file: plain bytes to the database, encrypted pages to the disk. */
export class EncryptedFile {
  #size: number;

  private constructor(
    private readonly disk: Disk,
    private readonly cipher: PageCipher,
    private readonly fd: number,
    private readonly header: FileHeader,
  ) {
    this.#size = contentSize(disk.size(fd), header.tail);
  }

  /** Makes the file, or empties it. */
  static create(disk: Disk, cipher: PageCipher, path: string, mode: number): EncryptedFile {
    const fd = disk.open(path, { mode });
    return EncryptedFile.start(disk, cipher, fd);
  }

  static open(disk: Disk, cipher: PageCipher, path: string): EncryptedFile {
    const fd = disk.open(path);
    const bytes = Buffer.alloc(HEADER);
    const read = readHeader(cipher, bytes.subarray(0, disk.read(fd, bytes, 0)));
    if (read.kind === 'ok') return new EncryptedFile(disk, cipher, fd, read.header);
    if (read.kind === 'blank') return EncryptedFile.adopt(disk, cipher, fd);
    disk.close(fd);
    throw new UnreadableFileError(read.kind);
  }

  private static start(disk: Disk, cipher: PageCipher, fd: number): EncryptedFile {
    const header = { fileId: cipher.newFileId(), tail: NO_TAIL };
    disk.write(fd, Buffer.concat([headerSector(cipher, header)], HEADER), 0);
    return new EncryptedFile(disk, cipher, fd, header);
  }

  /**
   * A header that never reached the disk takes the file's ID with it. What a file system does
   * with bytes that never arrived is done here too: the file keeps its length and reads as zeros.
   */
  private static adopt(disk: Disk, cipher: PageCipher, fd: number): EncryptedFile {
    const pages = pageOf(contentSize(disk.size(fd), NO_TAIL));
    disk.truncate(fd, 0);
    const file = EncryptedFile.start(disk, cipher, fd);
    if (pages > 0) file.truncate(pages * PAGE);
    return file;
  }

  get size(): number {
    return this.#size;
  }

  close(): void {
    this.disk.close(this.fd);
  }

  sync(): void {
    this.disk.sync(this.fd);
  }

  /** Returns the bytes read, fewer at the end of the file. */
  read(into: Uint8Array, position: number): number {
    const length = Math.min(into.length, this.#size - position);
    if (length <= 0) return 0;
    const first = pageOf(position);
    const plain = this.readPages(first, pageOf(position + length - 1));
    const from = position - first * PAGE;
    into.set(plain.subarray(from, from + length));
    return length;
  }

  write(data: Uint8Array, position: number): void {
    if (data.length === 0) return;
    const end = position + data.length;
    const first = pageOf(position);
    const last = pageOf(end - 1);
    if (end > this.#size) this.clearPadding(first);
    const plain = this.pagesAround(position, end, first, last);
    plain.set(data, position - first * PAGE);
    if (end <= this.#size) {
      this.writePages(first, plain);
      return;
    }
    const tail = tailFor(end);
    const announced = tail.length > 0 && last >= Math.ceil(this.#size / PAGE);
    if (announced) this.setTail(tail);
    this.writePages(first, plain);
    if (!announced) this.setTail(tail);
    this.#size = end;
  }

  truncate(size: number): void {
    if (size === this.#size) return;
    if (size > this.#size) this.clearPadding(Number.POSITIVE_INFINITY);
    this.setTail(tailFor(size));
    this.disk.truncate(this.fd, at(Math.ceil(size / PAGE)));
    this.#size = size;
  }

  /**
   * The bytes after the end in the last page may be left over from a longer file. They become
   * part of the file when it grows, so they are zeroed first. Page `except` on is written anyway.
   */
  private clearPadding(except: number): void {
    const { page, length } = tailFor(this.#size);
    if (length === 0 || page >= except) return;
    this.writePages(page, this.readPages(page, page));
  }

  /** The pages a write touches, with what is there now where it covers one only in part. */
  private pagesAround(position: number, end: number, first: number, last: number): Buffer {
    const plain = Buffer.alloc((last - first + 1) * PAGE);
    if (position > first * PAGE) this.readPages(first, first).copy(plain, 0);
    const lastIsPart = end < (last + 1) * PAGE;
    if (lastIsPart && (last > first || position === first * PAGE)) {
      this.readPages(last, last).copy(plain, (last - first) * PAGE);
    }
    return plain;
  }

  /** Zeros past the end of the file, whatever the disk holds there. */
  private readPages(first: number, last: number): Buffer {
    const plain = Buffer.alloc((last - first + 1) * PAGE);
    if (first * PAGE >= this.#size) return plain;
    const stored = Buffer.alloc(plain.length);
    this.disk.read(this.fd, stored, at(first));
    for (let page = first; page <= last && page * PAGE < this.#size; page += 1) {
      const from = (page - first) * PAGE;
      this.cipher
        .decrypt(this.header.fileId, page, stored.subarray(from, from + PAGE))
        .copy(plain, from);
    }
    const end = this.#size - first * PAGE;
    if (end < plain.length) plain.fill(0, end);
    return plain;
  }

  private writePages(first: number, plain: Buffer): void {
    const stored = Buffer.allocUnsafe(plain.length);
    for (let from = 0; from < plain.length; from += PAGE) {
      const page = first + from / PAGE;
      this.cipher
        .encrypt(this.header.fileId, page, plain.subarray(from, from + PAGE))
        .copy(stored, from);
    }
    this.disk.write(this.fd, stored, at(first));
  }

  private setTail(tail: Tail): void {
    const now = this.header.tail;
    if (now.page === tail.page && now.length === tail.length) return;
    this.header.tail = tail;
    this.disk.write(this.fd, headerSector(this.cipher, this.header), 0);
  }
}

/** A closed file's length, without changing it; for `stat`. */
export function readContentSize(disk: Disk, cipher: PageCipher, path: string): number {
  const fd = disk.open(path);
  try {
    const bytes = Buffer.alloc(HEADER);
    const read = readHeader(cipher, bytes.subarray(0, disk.read(fd, bytes, 0)));
    if (read.kind === 'wrong_key' || read.kind === 'not_encrypted') {
      throw new UnreadableFileError(read.kind);
    }
    return contentSize(disk.size(fd), read.kind === 'ok' ? read.header.tail : NO_TAIL);
  } finally {
    disk.close(fd);
  }
}
