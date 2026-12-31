import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { type Disk, nodeDisk } from './disk';
import { EncryptedFile, readContentSize } from './encrypted-file';
import { HEADER } from './file-header';
import { MemoryDisk } from './memory-disk';
import { DATA_KEY_BYTES, PAGE, PageCipher } from './page-cipher';
import { seededRandom } from './seeded-random';

const folder = mkdtempSync(join(tmpdir(), 'avchetan-file-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const cipher = new PageCipher(randomBytes(DATA_KEY_BYTES));

/** A plain file in memory, as the operating system would keep it. */
class PlainFile {
  bytes = Buffer.alloc(0);
  write(data: Uint8Array, position: number): void {
    this.truncate(Math.max(this.bytes.length, position + data.length));
    this.bytes.set(data, position);
  }
  truncate(size: number): void {
    const next = Buffer.alloc(size);
    this.bytes.copy(next, 0, 0, size);
    this.bytes = next;
  }
}

function randomSize(random: () => number): number {
  const near = Math.floor(random() * 4) * PAGE;
  // Often a page's edge, where the mistakes are.
  return random() < 0.4 ? near : Math.max(0, near + Math.floor((random() - 0.5) * 300));
}

function readWhole(file: EncryptedFile): Buffer {
  const bytes = Buffer.alloc(file.size);
  expect(file.read(bytes, 0)).toBe(file.size);
  return bytes;
}

describe('an encrypted file', () => {
  const disks: [string, () => { disk: Disk; path: string }][] = [
    ['in memory', () => ({ disk: new MemoryDisk(), path: '/file' })],
    ['on this computer’s disk', () => ({ disk: nodeDisk, path: join(folder, 'file') })],
  ];

  it.each(disks)('reads as a plain one after random writes and truncations, %s', (_name, make) => {
    const random = seededRandom(11);
    for (let round = 0; round < 12; round += 1) {
      const { disk, path } = make();
      const plain = new PlainFile();
      let file = EncryptedFile.create(disk, cipher, path, 0o600);
      for (let step = 0; step < 60; step += 1) {
        const luck = random();
        const position = randomSize(random);
        if (luck < 0.55) {
          const data = randomBytes(randomSize(random));
          file.write(data, position);
          if (data.length > 0) plain.write(data, position);
        } else if (luck < 0.8) {
          file.truncate(position);
          plain.truncate(position);
        } else if (luck < 0.9) {
          const part = Buffer.alloc(randomSize(random));
          const read = file.read(part, position);
          const want = plain.bytes.subarray(position, position + part.length);
          expect(part.subarray(0, read).equals(want)).toBe(true);
        } else {
          file.close();
          expect(readContentSize(disk, cipher, path)).toBe(plain.bytes.length);
          file = EncryptedFile.open(disk, cipher, path);
        }
        expect(file.size).toBe(plain.bytes.length);
      }
      expect(readWhole(file).equals(plain.bytes)).toBe(true);
      file.close();
    }
  });

  it('gives back flushed bytes after a power cut, whatever happened to later ones', () => {
    const random = seededRandom(5);
    for (let round = 0; round < 200; round += 1) {
      const disk = new MemoryDisk();
      const file = EncryptedFile.create(disk, cipher, '/file', 0o600);
      const kept = randomBytes(PAGE + 1 + Math.floor(random() * 3 * PAGE));
      file.write(kept, 0);
      file.sync();
      // Only appends: they must not cost what was there.
      file.write(randomBytes(randomSize(random) + 1), kept.length);
      const found = EncryptedFile.open(disk.cut(random), cipher, '/file');
      expect(found.size).toBeGreaterThanOrEqual(kept.length);
      expect(readWhole(found).subarray(0, kept.length).equals(kept)).toBe(true);
    }
  });

  it('keeps each untouched sector when a page is only half written', () => {
    const disk = new MemoryDisk();
    const file = EncryptedFile.create(disk, cipher, '/file', 0o600);
    const before = randomBytes(PAGE);
    file.write(before, 0);
    file.sync();
    const after = randomBytes(PAGE);
    const half = disk.copy();
    file.write(after, 0);
    // The first 4 KB of the new page over the old one, as the disk would leave it.
    const [stored] = [...disk.contents()];
    const fd = half.open('/file');
    half.write(fd, stored?.data.subarray(HEADER, HEADER + PAGE / 2) ?? Buffer.alloc(0), HEADER);
    const page = readWhole(EncryptedFile.open(half, cipher, '/file'));
    expect(page.subarray(0, PAGE / 2).equals(after.subarray(0, PAGE / 2))).toBe(true);
    expect(page.subarray(PAGE / 2).equals(before.subarray(PAGE / 2))).toBe(true);
  });

  it('tells a wrong key and a plain file from its own', () => {
    const disk = new MemoryDisk();
    EncryptedFile.create(disk, cipher, '/file', 0o600).close();
    const other = new PageCipher(randomBytes(DATA_KEY_BYTES));
    expect(() => EncryptedFile.open(disk, other, '/file')).toThrow('wrong_key');
    const fd = disk.open('/plain', { mode: 0o600 });
    disk.write(fd, Buffer.from('18\n'), 0);
    expect(() => EncryptedFile.open(disk, cipher, '/plain')).toThrow('not_encrypted');
  });

  it('writes the same bytes differently on each page and in each file', () => {
    const disk = new MemoryDisk();
    for (const path of ['/a', '/b']) {
      EncryptedFile.create(disk, cipher, path, 0o600).write(Buffer.alloc(2 * PAGE, 'x'), 0);
    }
    const pages = [...disk.contents()].flatMap(({ data }) => [
      data.subarray(HEADER, HEADER + PAGE).toString('hex'),
      data.subarray(HEADER + PAGE).toString('hex'),
    ]);
    expect(new Set(pages).size).toBe(4);
  });
});
