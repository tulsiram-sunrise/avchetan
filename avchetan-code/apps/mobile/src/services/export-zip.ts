import type { ExportFile } from '@avchetan/db/sqlite';
import { ValidationError } from '@avchetan/shared';
import type { RecoveryKey } from '@avchetan/sync';
import {
  configure,
  type FileEntry,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';

/**
 * Encrypted exports (security spec §12): one AES-256 ZIP (WinZip's AE-2 format) locked with the
 * recovery key, exactly as the saved key file holds it, so it opens without Avchetan in 7-Zip
 * and other tools that read AES ZIPs. The PC writes the same kind with the Rust `zip` crate.
 *
 * Hermes has no Web Crypto, compression streams or workers: zip.js then derives the key and
 * encrypts in plain JavaScript, and the files are stored without compression.
 */
configure({ useWebWorkers: false, useCompressionStream: false });

/** WinZip's AES strength 3: AES-256. */
const AES_256 = 3;

/**
 * The export's files as one locked ZIP. It is opened again with the key and compared before it
 * is returned, so an export that wouldn't open is never saved.
 */
export async function lockedExportZip(
  files: readonly ExportFile[],
  key: RecoveryKey,
  modified: Date,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const plain = files.map((file) => ({ name: file.name, bytes: encoder.encode(file.content) }));
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    password: key,
    encryptionStrength: AES_256,
    level: 0,
    lastModDate: modified,
  });
  for (const file of plain) await writer.add(file.name, new Uint8ArrayReader(file.bytes));
  const zip = await writer.close();

  const opened = await openLockedZip(zip, key);
  const same =
    opened.size === plain.length &&
    plain.every((file) => {
      const bytes = opened.get(file.name);
      return bytes !== undefined && equalBytes(bytes, file.bytes);
    });
  if (!same) {
    throw new ValidationError('export_failed', "The new export didn't open with the recovery key");
  }
  return zip;
}

/** Every file in a locked ZIP, by name; throws when the key is wrong or a file is damaged. */
export async function openLockedZip(
  zip: Uint8Array,
  key: string,
): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new Uint8ArrayReader(zip), { password: key });
  try {
    const out = new Map<string, Uint8Array>();
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      out.set(entry.filename, await (entry as FileEntry).getData(new Uint8ArrayWriter()));
    }
    return out;
  } finally {
    await reader.close();
  }
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
