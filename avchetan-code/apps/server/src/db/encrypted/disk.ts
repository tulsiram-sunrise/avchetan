import {
  chmodSync,
  closeSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  utimesSync,
  writeSync,
} from 'node:fs';

/** What the encrypted file layer asks of the disk under it; the tests put a disk that loses power here. */
export type Disk = {
  stat(path: string): DiskStat;
  readdir(path: string): string[];
  mkdir(path: string, mode: number): void;
  rmdir(path: string): void;
  rename(from: string, to: string): void;
  unlink(path: string): void;
  chmod(path: string, mode: number): void;
  utimes(path: string, atimeMs: number, mtimeMs: number): void;
  /** Opens to read and write; `create` makes the file, or empties it. */
  open(path: string, create?: { mode: number }): number;
  close(fd: number): void;
  size(fd: number): number;
  /** Fills `into` from `position`; returns the bytes read, fewer only at the end of the file. */
  read(fd: number, into: Uint8Array, position: number): number;
  /** Writes all of `data`, or throws. */
  write(fd: number, data: Uint8Array, position: number): void;
  truncate(fd: number, size: number): void;
  /** Returns once the file is on the disk itself, not only in the system's memory. */
  sync(fd: number): void;
  syncDir(path: string): void;
};

export type DiskStat = {
  isDirectory: boolean;
  mode: number;
  size: number;
  atimeMs: number;
  mtimeMs: number;
  ctimeMs: number;
};

function readAll(fd: number, into: Uint8Array, position: number): number {
  let done = 0;
  while (done < into.length) {
    const read = readSync(fd, into, done, into.length - done, position + done);
    if (read === 0) break;
    done += read;
  }
  return done;
}

function writeAll(fd: number, data: Uint8Array, position: number): void {
  let done = 0;
  while (done < data.length) {
    done += writeSync(fd, data, done, data.length - done, position + done);
  }
}

function syncDir(path: string): void {
  // Windows can't flush a folder; NTFS keeps its own journal of names.
  if (process.platform === 'win32') return;
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export const nodeDisk: Disk = {
  stat(path) {
    const stat = lstatSync(path);
    const { mode, size, atimeMs, mtimeMs, ctimeMs } = stat;
    return { isDirectory: stat.isDirectory(), mode, size, atimeMs, mtimeMs, ctimeMs };
  },
  readdir: (path) => readdirSync(path),
  mkdir: (path, mode) => void mkdirSync(path, { mode }),
  rmdir: (path) => rmdirSync(path),
  rename: (from, to) => renameSync(from, to),
  unlink: (path) => unlinkSync(path),
  chmod: (path, mode) => chmodSync(path, mode),
  utimes: (path, atimeMs, mtimeMs) => utimesSync(path, atimeMs / 1000, mtimeMs / 1000),
  open: (path, create) => (create ? openSync(path, 'w+', create.mode) : openSync(path, 'r+')),
  close: (fd) => closeSync(fd),
  size: (fd) => fstatSync(fd).size,
  read: readAll,
  write: writeAll,
  truncate: (fd, size) => ftruncateSync(fd, size),
  sync: (fd) => fsyncSync(fd),
  syncDir,
};
