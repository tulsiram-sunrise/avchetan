/**
 * Cuts the power under a hub's database many times and counts what is lost (ADR-0045):
 *   pnpm --filter @avchetan/server power-cuts [seed] [rounds]
 * The disk is simulated (src/db/encrypted/memory-disk.ts). It compares the encrypted files with
 * plain ones, each as PGlite starts by default (no flushing) and with flushing.
 */
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { BaseFilesystem, ERRNO_CODES, type FsStats } from '@electric-sql/pglite/basefs';
import { durableStartParams, EncryptedFilesystem } from '../src/db/encrypted/encrypted-filesystem';
import { MemoryDisk } from '../src/db/encrypted/memory-disk';
import { cutsWhileWriting, type OpenOn, outcomeOf, prepare } from '../src/db/encrypted/power-cuts';
import { seededRandom } from '../src/db/encrypted/seeded-random';

/** PGlite's files as they are, on the simulated disk: what a hub has today. */
class PlainFilesystem extends BaseFilesystem {
  constructor(private readonly disk: MemoryDisk) {
    super('/db');
  }
  override async init(pg: PGlite, options: Parameters<BaseFilesystem['init']>[1]) {
    if (!this.disk.readdir('').includes('db')) this.disk.mkdir('/db', 0o700);
    const { emscriptenOpts } = await super.init(pg, options);
    type Stream = { nfd?: number };
    type Module = {
      FS: { lookupPath(path: string): { node: { stream_ops: Record<string, unknown> } } };
    };
    const mounted = (module: unknown) => {
      const { node } = (module as Module).FS.lookupPath('/pglite/data');
      node.stream_ops.fsync = ({ nfd }: Stream) => {
        if (nfd) this.disk.sync(nfd);
        else this.disk.syncDir();
        return 0;
      };
    };
    return {
      emscriptenOpts: { ...emscriptenOpts, preRun: [...(emscriptenOpts.preRun ?? []), mounted] },
    };
  }
  private on<T>(action: () => T): T {
    try {
      return action();
    } catch (error) {
      const code = (error as { code: keyof typeof ERRNO_CODES }).code;
      throw Object.assign(new Error(code), { code: ERRNO_CODES[code] ?? 29 });
    }
  }
  private at = (path: string) => join('/db', path);
  private stats(size: number, folder: boolean): FsStats {
    const mode = folder ? 0o40700 : 0o100600;
    const zero = { dev: 0, ino: 0, uid: 0, gid: 0, rdev: 0, atime: 0, mtime: 0, ctime: 0 };
    return { ...zero, mode, nlink: 1, size, blksize: 8192, blocks: Math.ceil(size / 512) };
  }
  lstat(path: string): FsStats {
    const stat = this.on(() => this.disk.stat(this.at(path)));
    return this.stats(stat.size, stat.isDirectory);
  }
  fstat = (fd: number) => this.stats(this.disk.size(fd), false);
  open = (path: string) => this.on(() => this.disk.open(this.at(path)));
  close = (fd: number) => this.disk.close(fd);
  read(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number {
    return this.disk.read(fd, buffer.subarray(offset, offset + length), position);
  }
  write(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number {
    const memory = buffer as unknown as ArrayBuffer;
    this.disk.write(fd, new Uint8Array(memory, offset, length), position);
    return length;
  }
  writeFile(path: string): void {
    this.on(() => this.disk.close(this.disk.open(this.at(path), { mode: 0o600 })));
  }
  truncate(path: string, size: number): void {
    this.on(() => {
      const fd = this.disk.open(this.at(path));
      this.disk.truncate(fd, size);
      this.disk.close(fd);
    });
  }
  rename = (from: string, to: string) =>
    this.on(() => this.disk.rename(this.at(from), this.at(to)));
  unlink = (path: string) => this.on(() => this.disk.unlink(this.at(path)));
  mkdir = (path: string) => this.on(() => this.disk.mkdir(this.at(path), 0o700));
  rmdir = (path: string) => this.on(() => this.disk.rmdir(this.at(path)));
  readdir = (path: string) => this.on(() => ['.', '..', ...this.disk.readdir(this.at(path))]);
  chmod(): void {}
  utimes(): void {}
}

const key = randomBytes(64);
const flushed = durableStartParams(PGlite.defaultStartParams);
const WAYS: Record<string, OpenOn> = {
  'plain, as today': (disk) => ({ fs: new PlainFilesystem(disk) }),
  'plain, flushing': (disk) => ({ fs: new PlainFilesystem(disk), startParams: flushed }),
  'encrypted, not flushing': (disk) => ({ fs: new EncryptedFilesystem('/db', key, disk) }),
  'encrypted, flushing': (disk) => ({
    fs: new EncryptedFilesystem('/db', key, disk),
    startParams: flushed,
  }),
};

const seed = Number(process.argv[2] ?? 1);
const rounds = Number(process.argv[3] ?? 2);
const only = process.argv[4];

for (const [name, on] of Object.entries(WAYS)) {
  if (only && !name.startsWith(only)) continue;
  const base = new MemoryDisk();
  await prepare(base, on);
  const counts = { ok: 0, lost: 0, damaged: 0 };
  const reasons = new Set<string>();
  for (let round = 0; round < rounds; round += 1) {
    const random = seededRandom(seed * 1000 + round);
    const cuts = await cutsWhileWriting(base.copy(), on, { changes: 60, chance: 0.03, random });
    for (const cut of cuts) {
      const { outcome, why } = await outcomeOf(cut, on, random() < 0.5 ? random : undefined);
      counts[outcome] += 1;
      if (outcome !== 'ok') reasons.add(`${outcome}: ${why}`.slice(0, 110));
    }
  }
  process.stdout.write(`${name}: ${JSON.stringify(counts)}\n`);
  for (const reason of [...reasons].slice(0, 6)) process.stdout.write(`    ${reason}\n`);
}
// A database that failed to open keeps the process alive.
process.exit(0);
