import type { Disk, DiskStat } from './disk';
import { SECTOR } from './page-cipher';

const BLOCK = 4096;

/** Bytes in blocks that copies share, so keeping a copy at every flush is cheap. */
class Content {
  constructor(
    public size = 0,
    private readonly blocks = new Map<number, Uint8Array>(),
  ) {}

  copy(): Content {
    return new Content(this.size, new Map(this.blocks));
  }

  read(into: Uint8Array, position: number): number {
    const length = Math.max(0, Math.min(into.length, this.size - position));
    into.fill(0, 0, length);
    this.eachBlock(position, length, (block, inBlock, at, count) => {
      const stored = this.blocks.get(block);
      if (stored) into.set(stored.subarray(inBlock, inBlock + count), at);
    });
    return length;
  }

  write(data: Uint8Array, position: number): void {
    this.eachBlock(position, data.length, (block, inBlock, at, count) => {
      const next = new Uint8Array(BLOCK);
      const old = this.blocks.get(block);
      if (old) next.set(old);
      next.set(data.subarray(at, at + count), inBlock);
      this.blocks.set(block, next);
    });
    this.size = Math.max(this.size, position + data.length);
  }

  truncate(size: number): void {
    const keep = Math.ceil(size / BLOCK);
    for (const block of this.blocks.keys()) if (block >= keep) this.blocks.delete(block);
    if (size < this.size && size % BLOCK > 0) {
      const rest = new Uint8Array(BLOCK - (size % BLOCK));
      if (this.blocks.has(keep - 1)) this.write(rest, size);
    }
    this.size = size;
  }

  private eachBlock(
    position: number,
    length: number,
    use: (block: number, inBlock: number, at: number, count: number) => void,
  ): void {
    for (let at = 0; at < length; ) {
      const inBlock = (position + at) % BLOCK;
      const count = Math.min(BLOCK - inBlock, length - at);
      use(Math.floor((position + at) / BLOCK), inBlock, at, count);
      at += count;
    }
  }
}

type Change = { write: Uint8Array; position: number } | { truncate: number };
type Inode = { now: Content; onDisk: Content; pending: Change[]; mode: number; time: number };
type Name = { inode: Inode | null; mode: number };
type Names = Map<string, Name>;

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}
const slashes = (path: string) => path.replaceAll('\\', '/');
const parent = (path: string) => path.slice(0, path.lastIndexOf('/'));

/**
 * A disk in memory that can lose power (tests only). What a program flushed is on it. Of the rest,
 * a cut keeps any part: whole writes, some of a write's sectors, only the new length, or nothing,
 * in any order between files. Names (new, renamed, deleted files) go through a journal, as on NTFS
 * and ext4: they are kept in order up to some point, and a flush keeps all before it.
 */
export class MemoryDisk implements Disk {
  readonly #fds = new Map<number, Inode>();
  #lastFd = 2;
  #journal: ((names: Names) => void)[] = [];
  /** Called before each change, so a test can cut the power there. */
  beforeChange: () => void = () => {};
  /** How many flushes were asked for. */
  syncs = 0;

  constructor(
    private readonly names: Names = new Map([['', { inode: null, mode: 0o40700 }]]),
    private readonly namesOnDisk: Names = new Map(names),
  ) {}

  private change(apply: (names: Names) => void): void {
    this.beforeChange();
    apply(this.names);
    this.#journal.push(apply);
  }

  private flushNames(): void {
    for (const apply of this.#journal) apply(this.namesOnDisk);
    this.#journal = [];
  }

  /** The disk as it could be found if the power went now. */
  cut(random: () => number): MemoryDisk {
    const names = new Map(this.namesOnDisk);
    const kept = Math.floor(random() * (this.#journal.length + 1));
    for (const apply of this.#journal.slice(0, kept)) apply(names);
    const found: Names = new Map();
    for (const [path, { inode, mode }] of names) {
      found.set(path, { inode: inode && afterCut(inode, random), mode });
    }
    return new MemoryDisk(found);
  }

  /** The disk as a killed program leaves it: the system still has every write. */
  copy(): MemoryDisk {
    const found: Names = new Map();
    for (const [path, { inode, mode }] of this.names) {
      const now = inode?.now.copy();
      found.set(path, {
        inode: inode && now ? { ...inode, now, onDisk: now.copy(), pending: [] } : null,
        mode,
      });
    }
    return new MemoryDisk(found);
  }

  /** Every file's raw bytes. */
  *contents(): Generator<{ path: string; data: Buffer }> {
    for (const [path, { inode }] of this.names) {
      if (!inode) continue;
      const data = Buffer.alloc(inode.now.size);
      inode.now.read(data, 0);
      yield { path, data };
    }
  }

  private find(path: string): Name {
    return this.names.get(slashes(path)) ?? fail('ENOENT');
  }

  private file(fd: number): Inode {
    return this.#fds.get(fd) ?? fail('EBADF');
  }

  stat(path: string): DiskStat {
    const { inode, mode } = this.find(path);
    const time = inode?.time ?? 0;
    const size = inode?.now.size ?? 0;
    return { isDirectory: !inode, mode, size, atimeMs: time, mtimeMs: time, ctimeMs: time };
  }

  readdir(path: string): string[] {
    const folder = slashes(path);
    if (this.find(path).inode) fail('ENOTDIR');
    return [...this.names.keys()]
      .filter((each) => each !== '' && parent(each) === folder)
      .map((each) => each.slice(folder.length + 1));
  }

  mkdir(path: string, mode: number): void {
    const full = slashes(path);
    if (this.names.has(full)) fail('EEXIST');
    this.change((names) => names.set(full, { inode: null, mode: 0o40000 | mode }));
  }

  rmdir(path: string): void {
    if (this.readdir(path).length > 0) fail('ENOTEMPTY');
    this.change((names) => names.delete(slashes(path)));
  }

  rename(from: string, to: string): void {
    this.find(from);
    const [old, next] = [slashes(from), slashes(to)];
    this.change((names) => {
      for (const [path, name] of [...names]) {
        if (path !== old && !path.startsWith(`${old}/`)) continue;
        names.delete(path);
        names.set(next + path.slice(old.length), name);
      }
    });
  }

  unlink(path: string): void {
    this.find(path);
    this.change((names) => names.delete(slashes(path)));
  }

  chmod(path: string, mode: number): void {
    const name = this.find(path);
    name.mode = (name.mode & 0o170000) | mode;
  }

  utimes(path: string, _atimeMs: number, mtimeMs: number): void {
    const { inode } = this.find(path);
    if (inode) inode.time = mtimeMs;
  }

  open(path: string, create?: { mode: number }): number {
    const full = slashes(path);
    let name = this.names.get(full);
    if (!name) {
      if (!create) fail('ENOENT');
      if (!this.names.has(parent(full))) fail('ENOENT');
      const empty = { now: new Content(), onDisk: new Content(), pending: [], time: 0 };
      const made: Name = { inode: { ...empty, mode: create.mode }, mode: 0o100000 | create.mode };
      this.change((names) => names.set(full, made));
      name = made;
    }
    this.#lastFd += 1;
    this.#fds.set(this.#lastFd, name.inode ?? fail('EISDIR'));
    if (create) this.truncate(this.#lastFd, 0);
    return this.#lastFd;
  }

  close(fd: number): void {
    this.file(fd);
    this.#fds.delete(fd);
  }

  size(fd: number): number {
    return this.file(fd).now.size;
  }

  read(fd: number, into: Uint8Array, position: number): number {
    return this.file(fd).now.read(into, position);
  }

  write(fd: number, data: Uint8Array, position: number): void {
    const inode = this.file(fd);
    this.beforeChange();
    inode.now.write(data, position);
    inode.pending.push({ write: Uint8Array.from(data), position });
  }

  truncate(fd: number, size: number): void {
    const inode = this.file(fd);
    if (inode.now.size === size) return;
    this.beforeChange();
    inode.now.truncate(size);
    inode.pending.push({ truncate: size });
  }

  sync(fd: number): void {
    const inode = this.file(fd);
    this.beforeChange();
    this.syncs += 1;
    inode.onDisk = inode.now.copy();
    inode.pending = [];
    this.flushNames();
  }

  syncDir(): void {
    this.beforeChange();
    this.flushNames();
  }
}

function afterCut(inode: Inode, random: () => number): Inode {
  const now = inode.onDisk.copy();
  for (const change of inode.pending) {
    const luck = random();
    if (luck < 0.3) continue;
    if ('truncate' in change) now.truncate(change.truncate);
    else keepPart(now, change.write, change.position, luck, random);
  }
  return { ...inode, now, onDisk: now.copy(), pending: [] };
}

function keepPart(
  content: Content,
  data: Uint8Array,
  position: number,
  luck: number,
  random: () => number,
): void {
  if (luck > 0.6) {
    content.write(data, position);
    return;
  }
  // The file has grown; of the bytes, only some sectors arrived.
  const end = position + data.length;
  if (end > content.size) content.truncate(end);
  if (luck < 0.4) return;
  for (let at = 0; at < data.length; ) {
    const count = Math.min(SECTOR - ((position + at) % SECTOR), data.length - at);
    if (random() < 0.5) content.write(data.subarray(at, at + count), position + at);
    at += count;
  }
}
