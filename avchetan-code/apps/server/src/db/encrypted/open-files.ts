import type { Disk } from './disk';
import { EncryptedFile, readContentSize } from './encrypted-file';
import type { PageCipher } from './page-cipher';

type Shared = { file: EncryptedFile; path: string; uses: number; changed: boolean };

/**
 * Files kept open after the database closes them. PGlite opens each new file several times in a
 * row, and Windows' virus scanner reads a changed file again at each opening: 22 s for a new
 * database, 4 s with this.
 */
const MAX_IDLE = 32;

/**
 * The files the database has open. Postgres opens one file several times, renames it and deletes
 * it while open, so each is opened once on the disk, shared, and follows its new name.
 */
export class OpenFiles {
  /** Open files by path, those nobody uses included. A deleted file is only in #byFd. */
  readonly #byPath = new Map<string, Shared>();
  readonly #byFd = new Map<number, Shared>();
  /** Oldest first. */
  readonly #idle = new Set<Shared>();
  /** Lengths of closed files: Postgres asks for them far more often than it opens files. */
  readonly #sizes = new Map<string, number>();
  #lastFd = 0;

  constructor(
    private readonly disk: Disk,
    private readonly cipher: PageCipher,
  ) {}

  /** Never 0: PGlite takes that for no file. */
  open(path: string): number {
    const shared = this.#byPath.get(path) ?? {
      file: EncryptedFile.open(this.disk, this.cipher, path),
      path,
      uses: 0,
      changed: false,
    };
    return this.use(shared);
  }

  create(path: string, data: Uint8Array, mode: number): void {
    const open = this.#byPath.get(path);
    if (open) open.file.truncate(0);
    const file = open?.file ?? EncryptedFile.create(this.disk, this.cipher, path, mode);
    const fd = this.use(open ?? { file, path, uses: 0, changed: true });
    this.toChange(fd)?.write(data, 0);
    this.close(fd);
  }

  private use(shared: Shared): number {
    shared.uses += 1;
    this.#lastFd += 1;
    this.#idle.delete(shared);
    this.#byPath.set(shared.path, shared);
    this.#byFd.set(this.#lastFd, shared);
    this.#sizes.delete(shared.path);
    return this.#lastFd;
  }

  /** The open file, or undefined for a number that isn't one. */
  get(fd: number): EncryptedFile | undefined {
    return this.#byFd.get(fd)?.file;
  }

  /** The file, noted as holding bytes that may not be on the disk yet. */
  toChange(fd: number): EncryptedFile | undefined {
    const shared = this.#byFd.get(fd);
    if (shared) shared.changed = true;
    return shared?.file;
  }

  sync(fd: number): void {
    const shared = this.#byFd.get(fd);
    if (shared) this.flush(shared);
  }

  /** Always asks the disk: `changed` only says whether closing the file has to. */
  private flush(shared: Shared): void {
    shared.file.sync();
    shared.changed = false;
  }

  close(fd: number): void {
    const shared = this.#byFd.get(fd);
    if (!shared) return;
    this.#byFd.delete(fd);
    shared.uses -= 1;
    if (shared.uses > 0) return;
    if (this.#byPath.get(shared.path) !== shared) {
      // Deleted while open: nothing of it is wanted.
      shared.file.close();
      return;
    }
    this.#idle.add(shared);
    const [oldest] = this.#idle;
    if (oldest && this.#idle.size > MAX_IDLE) this.letGo(oldest);
  }

  /** Closes a file nobody uses, flushed: a later `syncAll` can't reach it any more. */
  private letGo(shared: Shared): void {
    this.#idle.delete(shared);
    this.#byPath.delete(shared.path);
    this.#sizes.set(shared.path, shared.file.size);
    try {
      if (shared.changed) this.flush(shared);
    } finally {
      shared.file.close();
    }
  }

  size(path: string): number {
    const known = this.#byPath.get(path)?.file.size ?? this.#sizes.get(path);
    if (known !== undefined) return known;
    const size = readContentSize(this.disk, this.cipher, path);
    this.#sizes.set(path, size);
    return size;
  }

  truncate(path: string, size: number): void {
    const fd = this.open(path);
    try {
      this.toChange(fd)?.truncate(size);
    } finally {
      this.close(fd);
    }
  }

  /** Windows won't rename a folder, or replace a file, that is open. */
  beforeRename(from: string, to: string): void {
    for (const shared of [...this.#idle]) {
      if (isAtOrIn(shared.path, from) || shared.path === to) this.letGo(shared);
    }
  }

  /** The disk has renamed a file, or a folder and all in it. */
  renamed(from: string, to: string): void {
    this.removed(to);
    const moved = (path: string) => to + path.slice(from.length);
    for (const [path, shared] of [...this.#byPath]) {
      if (!isAtOrIn(path, from)) continue;
      this.#byPath.delete(path);
      shared.path = moved(path);
      this.#byPath.set(shared.path, shared);
    }
    for (const [path, size] of [...this.#sizes]) {
      if (this.#sizes.delete(path))
        this.#sizes.set(isAtOrIn(path, from) ? moved(path) : path, size);
    }
  }

  /** The disk is about to delete the name; whoever has the file open keeps it. */
  removed(path: string): void {
    const shared = this.#byPath.get(path);
    this.#byPath.delete(path);
    this.#sizes.delete(path);
    if (shared && this.#idle.delete(shared)) shared.file.close();
  }

  /** Flushes every open file with changes; the others were flushed when they were closed. */
  syncAll(): void {
    for (const shared of this.#byPath.values()) if (shared.changed) this.flush(shared);
  }

  closeAll(): void {
    for (const fd of [...this.#byFd.keys()]) this.close(fd);
    for (const shared of [...this.#idle]) this.letGo(shared);
  }
}

function isAtOrIn(path: string, folder: string): boolean {
  return path === folder || (path.startsWith(folder) && /[\\/]/.test(path[folder.length] ?? ''));
}
