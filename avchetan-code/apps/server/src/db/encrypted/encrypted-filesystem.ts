import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { BaseFilesystem, type FsStats } from '@electric-sql/pglite/basefs';
import { type Disk, nodeDisk } from './disk';
import { UnreadableFileError } from './encrypted-file';
import { HEADER, readHeader } from './file-header';
import { OpenFiles } from './open-files';
import { PAGE, PageCipher } from './page-cipher';

/** Emscripten's numbers for the errors a disk gives; Postgres acts on some, such as a full disk. */
const ERRNO: Record<string, number> = {
  EACCES: 2,
  EBADF: 8,
  EBUSY: 10,
  EEXIST: 20,
  EINVAL: 28,
  EIO: 29,
  EISDIR: 31,
  EMFILE: 33,
  ENOENT: 44,
  ENOSPC: 51,
  ENOTDIR: 54,
  ENOTEMPTY: 55,
  EPERM: 63,
  EROFS: 69,
};

/** PGlite passes `code` on to Postgres as a number; Node's is a word. */
class DiskError extends Error {
  readonly code: number;
  constructor(name: string, cause?: unknown) {
    super(`disk error ${name}`, { cause });
    this.code = ERRNO[name] ?? (ERRNO.EIO as number);
  }
}

function toDiskError(error: unknown): DiskError {
  const code = (error as { code?: unknown } | null)?.code;
  return new DiskError(typeof code === 'string' ? code : 'EIO', error);
}

/** The parts of Emscripten's file system this uses. */
type FsNode = { name: string; parent: FsNode; stream_ops: Record<string, unknown> };
type FsStream = { node: FsNode; nfd?: number };
type FsModule = { FS: { lookupPath(path: string): { node: FsNode } } };

/**
 * Postgres as PGlite starts it, but waiting for the disk: PGlite passes `-F`, which confirms a
 * change that is only in the system's memory, so a power cut could lose it or damage the database.
 */
export function durableStartParams(defaults: readonly string[]): string[] {
  // PGlite's own fdatasync does nothing, so the log is flushed with fsync.
  return [...defaults.filter((param) => param !== '-F'), '-c', 'wal_sync_method=fsync'];
}

/**
 * PGlite's data folder with every file encrypted (ADR-0045). PGlite stays pinned: its
 * `BaseFilesystem` is little documented, so an upgrade must pass this folder's tests.
 */
export class EncryptedFilesystem extends BaseFilesystem {
  readonly #disk: Disk;
  readonly #root: string;
  readonly #files: OpenFiles;
  #newFilesFlushed = false;

  constructor(root: string, key: Uint8Array, disk: Disk = nodeDisk) {
    super(root);
    this.#disk = disk;
    this.#root = root;
    this.#files = new OpenFiles(disk, new PageCipher(key));
  }

  override async init(pg: PGlite, options: Parameters<BaseFilesystem['init']>[1]) {
    this.onDisk(() => this.makeRoot());
    const { emscriptenOpts } = await super.init(pg, options);
    const mounted = (module: unknown) => this.receiveSyncs(module as FsModule);
    return {
      emscriptenOpts: { ...emscriptenOpts, preRun: [...(emscriptenOpts.preRun ?? []), mounted] },
    };
  }

  private makeRoot(): void {
    try {
      this.#disk.mkdir(this.#root, 0o700);
    } catch (error) {
      if ((error as { code?: unknown }).code !== 'EEXIST') throw error;
    }
  }

  /** BaseFilesystem leaves out `fsync`, which would then report a flush that never happened. */
  private receiveSyncs(module: FsModule): void {
    const { node } = module.FS.lookupPath('/pglite/data');
    node.stream_ops.fsync = (stream: FsStream) => {
      this.onDisk(() => {
        if (stream.nfd) this.#files.sync(stream.nfd);
        else this.#disk.syncDir(this.path(nodePath(stream.node)));
      });
      return 0;
    };
  }

  /** PGlite calls this after each query; the first time, a new database's files are flushed. */
  override async syncToFs(): Promise<void> {
    if (this.#newFilesFlushed) return;
    this.#newFilesFlushed = true;
    this.onDisk(() => this.#files.syncAll());
  }

  override async closeFs(): Promise<void> {
    this.onDisk(() => this.#files.closeAll());
  }

  private path(path: string): string {
    return join(this.#root, path);
  }

  private onDisk<T>(action: () => T): T {
    try {
      return action();
    } catch (error) {
      throw toDiskError(error);
    }
  }

  private openFile<T>(file: T | undefined): T {
    if (file === undefined) throw new DiskError('EBADF');
    return file;
  }

  /** Always the owner's alone: Windows reports others, and Postgres then refuses to start. */
  lstat(path: string): FsStats {
    return this.onDisk(() => {
      const full = this.path(path);
      const stat = this.#disk.stat(full);
      const mode = stat.isDirectory ? 0o40700 : 0o100600;
      return fsStats({ ...stat, mode }, stat.isDirectory ? 0 : this.#files.size(full));
    });
  }

  fstat(fd: number): FsStats {
    const { size } = this.openFile(this.#files.get(fd));
    // PGlite asks an open file only for its length.
    return fsStats({ mode: 0o100600, atimeMs: 0, mtimeMs: 0, ctimeMs: 0 }, size);
  }

  open(path: string): number {
    return this.onDisk(() => this.#files.open(this.path(path)));
  }

  close(fd: number): void {
    this.onDisk(() => this.#files.close(fd));
  }

  read(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number {
    const file = this.openFile(this.#files.get(fd));
    return this.onDisk(() => file.read(bytes(buffer, offset, length), position));
  }

  write(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number {
    const file = this.openFile(this.#files.toChange(fd));
    this.onDisk(() => file.write(bytes(buffer, offset, length), position));
    return length;
  }

  writeFile(path: string, data: string | Uint8Array, options?: { mode?: number }): void {
    const content = typeof data === 'string' ? Buffer.from(data) : data;
    const mode = (options?.mode ?? 0o600) & 0o777;
    this.onDisk(() => this.#files.create(this.path(path), content, mode));
  }

  truncate(path: string, size: number): void {
    this.onDisk(() => this.#files.truncate(this.path(path), size));
  }

  rename(from: string, to: string): void {
    this.onDisk(() => {
      const [old, next] = [this.path(from), this.path(to)];
      this.#files.beforeRename(old, next);
      this.#disk.rename(old, next);
      this.#files.renamed(old, next);
    });
  }

  unlink(path: string): void {
    this.onDisk(() => {
      this.#files.removed(this.path(path));
      this.#disk.unlink(this.path(path));
    });
  }

  mkdir(path: string, options?: { mode?: number }): void {
    this.onDisk(() => this.#disk.mkdir(this.path(path), (options?.mode ?? 0o700) & 0o777));
  }

  rmdir(path: string): void {
    this.onDisk(() => this.#disk.rmdir(this.path(path)));
  }

  readdir(path: string): string[] {
    return this.onDisk(() => ['.', '..', ...this.#disk.readdir(this.path(path))]);
  }

  chmod(path: string, mode: number): void {
    this.onDisk(() => this.#disk.chmod(this.path(path), mode & 0o777));
  }

  utimes(path: string, atime: number, mtime: number): void {
    this.onDisk(() => this.#disk.utimes(this.path(path), atime, mtime));
  }
}

/** PGlite hands `write` its whole memory, not a view of it. */
function bytes(buffer: Uint8Array | ArrayBufferLike, offset: number, length: number): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? buffer.subarray(offset, offset + length)
    : new Uint8Array(buffer, offset, length);
}

function nodePath(node: FsNode): string {
  const names: string[] = [];
  for (let each = node; each.parent !== each; each = each.parent) names.unshift(each.name);
  // The first name is the folder's own mount point.
  return names.join('/');
}

function fsStats(
  stat: { mode: number; atimeMs: number; mtimeMs: number; ctimeMs: number },
  size: number,
): FsStats {
  return {
    dev: 0,
    ino: 0,
    mode: stat.mode,
    nlink: 1,
    uid: 0,
    gid: 0,
    rdev: 0,
    size,
    blksize: PAGE,
    blocks: Math.ceil(size / 512),
    atime: stat.atimeMs,
    mtime: stat.mtimeMs,
    ctime: stat.ctimeMs,
  };
}

export type DataFolder = 'none' | 'ok' | 'wrong_key' | 'not_encrypted';

/** What the folder holds, asked before the database is opened on it: every one has PG_VERSION. */
export function checkDataFolder(root: string, key: Uint8Array, disk: Disk = nodeDisk): DataFolder {
  let fd: number;
  try {
    fd = disk.open(join(root, 'PG_VERSION'));
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return 'none';
    throw error;
  }
  try {
    const header = Buffer.alloc(HEADER);
    const read = readHeader(new PageCipher(key), header.subarray(0, disk.read(fd, header, 0)));
    return read.kind === 'blank' ? 'not_encrypted' : read.kind;
  } finally {
    disk.close(fd);
  }
}

export { UnreadableFileError };
