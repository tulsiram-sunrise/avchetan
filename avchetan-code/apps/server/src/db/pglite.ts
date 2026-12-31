import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { DurableNodeFS } from './durable-node-fs';
import { durableStartParams, EncryptedFilesystem } from './encrypted/encrypted-filesystem';

/**
 * Embedded Postgres with pgvector: in memory (tests), in a readable folder, or in one encrypted
 * with `key`. On a disk it waits for the disk, so a power cut loses no confirmed change.
 */
export function createPglite(
  place: { folder: string; key?: Uint8Array } | null,
  load?: Blob,
): Promise<PGlite> {
  const extensions = { vector };
  if (!place) return PGlite.create({ extensions });
  const { folder, key } = place;
  return PGlite.create({
    extensions,
    fs: key ? new EncryptedFilesystem(folder, key) : new DurableNodeFS(folder),
    startParams: durableStartParams(PGlite.defaultStartParams),
    ...(load ? { loadDataDir: load } : {}),
  });
}
