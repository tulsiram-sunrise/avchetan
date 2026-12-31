import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkDataFolder, durableStartParams, EncryptedFilesystem } from './encrypted-filesystem';
import { MemoryDisk } from './memory-disk';
import { DATA_KEY_BYTES } from './page-cipher';
import { type Cut, cutsWhileWriting, type OpenOn, outcomeOf, prepare } from './power-cuts';
import { seededRandom } from './seeded-random';

const key = randomBytes(DATA_KEY_BYTES);
const startParams = durableStartParams(PGlite.defaultStartParams);
const on: OpenOn = (disk) => ({ fs: new EncryptedFilesystem('/db', key, disk), startParams });

describe('a database on encrypted files, when the power goes', () => {
  const random = seededRandom(3);
  let cuts: Cut[] = [];

  beforeAll(async () => {
    const disk = new MemoryDisk();
    await prepare(disk, on);
    cuts = await cutsWhileWriting(disk, on, { changes: 40, chance: 0.03, random });
  });

  // The whole measurement, with plain files beside it, is `pnpm power-cuts`.
  it('keeps every confirmed change, also when it goes again during the repair', async () => {
    expect(cuts.length).toBeGreaterThan(5);
    for (const cut of cuts.slice(0, 8)) {
      expect(await outcomeOf(cut, on, random)).toEqual({ outcome: 'ok', why: '' });
    }
  }, 120_000);
});

describe('an encrypted hub folder on this computer', () => {
  const root = mkdtempSync(join(tmpdir(), 'avchetan-hub-'));
  const folder = join(root, 'data');
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

  const open = () => PGlite.create({ fs: new EncryptedFilesystem(folder, key), startParams });

  /** Starts the writer, kills it at once after `rows` more rows, and returns the confirmed ones. */
  function writeThenKill(rows: number): Promise<number[]> {
    const script = join(import.meta.dirname, 'kill-child.ts');
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', script, folder, key.toString('hex')],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let text = '';
    return new Promise((resolve, reject) => {
      child.on('error', reject);
      child.stdout.on('data', (data) => {
        text += data;
        if (text.split('\n').length > rows) child.kill('SIGKILL');
      });
      child.on('exit', () => resolve(text.split('\n').slice(0, -1).map(Number)));
    });
  }

  it('keeps every confirmed row when the program is killed, and holds nothing readable', async () => {
    const confirmed = [...(await writeThenKill(5)), ...(await writeThenKill(60))];
    expect(confirmed.length).toBeGreaterThanOrEqual(65);
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((name) => join(folder, name))
      .filter((path) => statSync(path).isFile());
    expect(files.length).toBeGreaterThan(900);
    const readable = files.filter((path) => {
      const bytes = readFileSync(path);
      return bytes.includes('private thought') || bytes.includes('PostgreSQL');
    });
    expect(readable).toEqual([]);

    const db = await open();
    const { rows } = await db.query<{ id: number }>('select id from rows');
    const found = new Set(rows.map(({ id }) => id));
    expect(confirmed.filter((id) => !found.has(id))).toEqual([]);
    await db.exec('reindex table rows');
    await db.close();
  }, 120_000);

  it('is told apart from no folder, another key’s and a plain one', async () => {
    expect(checkDataFolder(folder, key)).toBe('ok');
    expect(checkDataFolder(folder, randomBytes(DATA_KEY_BYTES))).toBe('wrong_key');
    expect(checkDataFolder(join(root, 'nowhere'), key)).toBe('none');
    const disk = new MemoryDisk();
    disk.mkdir('/db', 0o700);
    disk.write(disk.open('/db/PG_VERSION', { mode: 0o600 }), Buffer.from('18\n'), 0);
    expect(checkDataFolder('/db', key, disk)).toBe('not_encrypted');
  });
});

describe('the start options', () => {
  it('make the database wait for the disk', async () => {
    const disk = new MemoryDisk();
    const db = await PGlite.create(on(disk));
    const { rows } = await db.query(
      "select current_setting('fsync') as fsync, current_setting('wal_sync_method') as method",
    );
    expect(rows).toEqual([{ fsync: 'on', method: 'fsync' }]);
    const before = disk.syncs;
    await db.exec('create table made (id int)');
    expect(disk.syncs).toBeGreaterThan(before);
    await db.close();
  });
});
