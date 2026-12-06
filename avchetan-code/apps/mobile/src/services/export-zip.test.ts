import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExportFile } from '@avchetan/db/sqlite';
import type { RecoveryKey } from '@avchetan/sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The phone gets zip.js's React Native build (package.json `react-native` condition); test that
// one, not the browser build Node would pick.
vi.mock('@zip.js/zip.js', () => {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('@zip.js/zip.js/package.json'));
  return require(join(root, 'index-native.cjs'));
});

const { lockedExportZip, openLockedZip } = await import('./export-zip');

// A made-up key in the recovery key's shape, in two halves so secret scanners see no key. The
// PC's test (src-tauri/src/export_zip.rs) opens a ZIP made with it.
const KEY = `AGE-SECRET-KEY-PQ-${'1'}${'Q'.repeat(58)}` as RecoveryKey;
const FILES: ExportFile[] = [
  { name: 'avchetan-export.json', content: '{"format":"avchetan-export"}\n' },
  { name: 'raw_logs.csv', content: 'id,text\r\n1,Walked to the lake\r\n' },
];
const MODIFIED = new Date(2026, 11, 6, 10, 15, 0);
const PC_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../desktop/src-tauri/src/testdata/made-up-export.zip',
);

const text = (bytes: Uint8Array | undefined) => Buffer.from(bytes ?? []).toString('utf8');

describe('lockedExportZip', () => {
  // Hermes has no Web Crypto (only getRandomValues, polyfilled), no compression streams and
  // no workers, and some versions no TextDecoder.
  beforeEach(() => {
    const nodeRandom = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    vi.stubGlobal('crypto', { getRandomValues: nodeRandom });
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);
    vi.stubGlobal('Worker', undefined);
    vi.stubGlobal('TextDecoder', undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('makes an AES-256 ZIP that opens with the recovery key only', async () => {
    expect(globalThis.crypto.subtle).toBeUndefined();

    const zip = await lockedExportZip(FILES, KEY, MODIFIED);

    const opened = await openLockedZip(zip, KEY);
    expect([...opened.keys()]).toEqual(['avchetan-export.json', 'raw_logs.csv']);
    expect(text(opened.get('raw_logs.csv'))).toBe(FILES[1]?.content);
    await expect(openLockedZip(zip, `${KEY.slice(0, -1)}P`)).rejects.toThrow();
    // Nothing of the content is readable in the file itself.
    expect(Buffer.from(zip).includes('Walked')).toBe(false);
    // WinZip AES (compression method 99) in the first local file header.
    expect(Buffer.from(zip).readUInt16LE(8)).toBe(99);
    if (process.env.WRITE_EXPORT_FIXTURE === '1') writeFileSync(PC_FIXTURE, zip);
  });

  it("opens the fixture the PC's test reads", async () => {
    const opened = await openLockedZip(readFileSync(PC_FIXTURE), KEY);
    expect(text(opened.get('raw_logs.csv'))).toBe(FILES[1]?.content);
  });
});
