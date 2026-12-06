import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createNodeSqliteExecutor } from '../testing';

describe('createNodeSqliteExecutor', () => {
  const dirs: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'avchetan-node-sqlite-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('opens a plain database file', () => {
    const path = join(tempDir(), 'plain.db');
    const first = createNodeSqliteExecutor(path);
    first.raw.exec('CREATE TABLE notes (id TEXT)');
    first.raw.close();

    const again = createNodeSqliteExecutor(path);
    expect(again.raw.prepare('SELECT count(*) AS n FROM notes').get()).toEqual({ n: 0 });
    again.raw.close();
  });

  it('names an encrypted PC database instead of failing on it', () => {
    // SQLCipher files start with random bytes, not "SQLite format 3".
    const path = join(tempDir(), 'avchetan.db');
    writeFileSync(path, Buffer.alloc(4096, 7));

    expect(() => createNodeSqliteExecutor(path)).toThrow(/is encrypted/);
  });
});
