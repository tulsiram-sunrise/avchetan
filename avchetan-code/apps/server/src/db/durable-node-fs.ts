import { closeSync, existsSync, fsyncSync, openSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { NodeFS } from '@electric-sql/pglite/nodefs';

type Stream = { nfd: number; node: { mode: number } };
type Module = {
  FS: {
    ErrnoError: new (errno: number) => Error;
    isDir(mode: number): boolean;
    filesystems: { NODEFS: { stream_ops: Record<string, unknown> } };
  };
};

const EIO = 29;

/** Windows refuses to flush a folder; NTFS keeps its names in a journal of its own. */
const FOLDERS_FLUSH = process.platform !== 'win32';

/**
 * PGlite's own folder on disk, for a hub that isn't encrypted yet, with one thing added: PGlite's
 * never passes Postgres' flushes on, so a power cut could lose confirmed changes (ADR-0045).
 */
export class DurableNodeFS extends NodeFS {
  #isNew: boolean;

  constructor(
    private readonly folder: string,
    /** For tests. */
    private readonly sync: (fd: number) => void = fsyncSync,
  ) {
    super(folder);
    this.#isNew = !existsSync(join(folder, 'PG_VERSION'));
  }

  override async init(pg: PGlite, options: Parameters<NodeFS['init']>[1]) {
    const { emscriptenOpts } = await super.init(pg, options);
    const receiveSyncs = (module: unknown) => {
      const { FS } = module as Module;
      FS.filesystems.NODEFS.stream_ops.fsync = ({ nfd, node }: Stream) => {
        if (FS.isDir(node.mode) && !FOLDERS_FLUSH) return 0;
        try {
          this.sync(nfd);
        } catch {
          throw new FS.ErrnoError(EIO);
        }
        return 0;
      };
    };
    return {
      emscriptenOpts: {
        ...emscriptenOpts,
        preRun: [...(emscriptenOpts.preRun ?? []), receiveSyncs],
      },
    };
  }

  /** PGlite calls this after each query; the first time, a new database's files are flushed. */
  override async syncToFs(): Promise<void> {
    if (!this.#isNew) return;
    this.#isNew = false;
    for (const each of readdirSync(this.folder, { recursive: true, withFileTypes: true })) {
      const path = join(each.parentPath, each.name);
      if (each.isFile()) syncPath(path, 'r+');
      else if (each.isDirectory() && FOLDERS_FLUSH) syncPath(path, 'r');
    }
    if (FOLDERS_FLUSH) syncPath(this.folder, 'r');
  }
}

function syncPath(path: string, flags: 'r' | 'r+'): void {
  const fd = openSync(path, flags);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
