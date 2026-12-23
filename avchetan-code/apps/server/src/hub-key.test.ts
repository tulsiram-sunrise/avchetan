import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError, createMonotonicClock } from '@avchetan/shared';
import { encodeKey, newKeyPair } from '@avchetan/sync/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadServerIdentity } from './auth';
import { openTestDatabase } from './db/testing';
import { loadHubKey, recordHubPublicKey } from './hub-key';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'avchetan-hub-key-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('loadHubKey', () => {
  it('takes HUB_SECRET_KEY and writes no file', async () => {
    const pair = newKeyPair();
    const file = join(dir, 'hub-secret-key.txt');

    const key = await loadHubKey({ configured: encodeKey(pair.secretKey), file });

    expect(key.source).toBe('env');
    expect(key.publicKey).toEqual(pair.publicKey);
    await expect(stat(file)).rejects.toThrow();
  });

  it('derives a lasting key from a value a host generated (Render: 256 bits in base64)', async () => {
    const generated = Buffer.from(newKeyPair().secretKey).toString('base64');
    const file = join(dir, 'hub-secret-key.txt');

    const first = await loadHubKey({ configured: generated, file });
    const again = await loadHubKey({
      configured: `${generated}
`,
      file,
    });
    const changed = `${generated.startsWith('x') ? 'y' : 'x'}${generated.slice(1)}`;
    const other = await loadHubKey({ configured: changed, file });

    expect(generated).toHaveLength(44);
    expect(first.source).toBe('env');
    expect(again.publicKey).toEqual(first.publicKey);
    expect(other.publicKey).not.toEqual(first.publicKey);
    await expect(stat(file)).rejects.toThrow();
  });

  it.each(['too-short', 'a'.repeat(31), `${'!'.repeat(43)}`])(
    'refuses HUB_SECRET_KEY %s',
    async (configured) => {
      const error = await loadHubKey({ configured, file: join(dir, 'k.txt') }).catch(
        (e: unknown) => e,
      );

      expect((error as AppError).code).toBe('hub_key_invalid');
    },
  );

  it('makes a key on the first start and reads the same one afterwards', async () => {
    const file = join(dir, 'secrets', 'hub-secret-key.txt');

    const made = await loadHubKey({ configured: undefined, file });
    const again = await loadHubKey({ configured: undefined, file });

    expect(made.source).toBe('made');
    expect(again.source).toBe('file');
    expect(again.publicKey).toEqual(made.publicKey);
    expect((await readFile(file, 'utf8')).trim()).toBe(encodeKey(made.secretKey));
  });

  it.skipIf(process.platform === 'win32')('lets only its owner read the file', async () => {
    const file = join(dir, 'hub-secret-key.txt');

    await loadHubKey({ configured: undefined, file });

    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('refuses a damaged file instead of making a new key', async () => {
    const file = join(dir, 'hub-secret-key.txt');
    await writeFile(file, 'not-a-key\n');

    const error = await loadHubKey({ configured: undefined, file }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('hub_key_invalid');
    expect(await readFile(file, 'utf8')).toBe('not-a-key\n');
  });
});

describe('recordHubPublicKey', () => {
  it('notices when the hub starts with another key', async () => {
    const database = await openTestDatabase();
    try {
      const clock = createMonotonicClock({ source: () => Date.parse('2026-12-01T10:00:00.000Z') });
      await database.migrate(() => clock.now());
      const { serverId } = await loadServerIdentity(database.db, 'made-up-secret'.repeat(3));
      const first = newKeyPair().publicKey;

      expect(await recordHubPublicKey(database.db, serverId, first)).toBe('first');
      expect(await recordHubPublicKey(database.db, serverId, first)).toBe('same');
      expect(await recordHubPublicKey(database.db, serverId, newKeyPair().publicKey)).toBe(
        'changed',
      );
    } finally {
      await database.close();
    }
  });
});
