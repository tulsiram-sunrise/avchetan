import { hkdfSync, randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { AppError, ValidationError } from '@avchetan/shared';
import { decryptBackup, encryptBackup, type RecoveryKey } from '@avchetan/sync';
import { z } from 'zod';
import { DATA_KEY_BYTES } from '../db/encrypted/page-cipher';
import { hubPaths, replaceFile } from './folder';

/**
 * The key of the hub's files (hub-encryption.md §1): random, only for them, never shown. The
 * desktop app passes it from Credential Manager; a hub run on its own keeps it in a file outside
 * the data folder. Neither set: the hub's data stays readable.
 */
export type DataKeySource = { configured?: string | undefined; file?: string | undefined };

/** 64 bytes in base64url, as Avchetan writes the key. */
const KEY_TEXT_LENGTH = 86;
/** A host's own random value, as for HUB_SECRET_KEY. */
const MIN_GENERATED_LENGTH = 32;

export const encodeDataKey = (key: Uint8Array) => Buffer.from(key).toString('base64url');

function decodeDataKey(text: string): Buffer | null {
  const key = Buffer.from(text, 'base64url');
  return key.length === DATA_KEY_BYTES && encodeDataKey(key) === text ? key : null;
}

function keyFromSetting(value: string): Buffer | null {
  if (value.length === KEY_TEXT_LENGTH) return decodeDataKey(value);
  if (value.length < MIN_GENERATED_LENGTH) return null;
  return Buffer.from(hkdfSync('sha256', value, '', 'avchetan hub data key v1', DATA_KEY_BYTES));
}

const invalid = (what: string) => new AppError('hub_data_key_invalid', `${what} is not a data key`);

/** The key of the server device's saved copy (fallback/sealed-copy.ts), which never sees the data key. */
export const copyKeyFrom = (key: Uint8Array) =>
  Buffer.from(hkdfSync('sha256', key, '', 'avchetan server device copy v1', 32));

export const canKeepKey = (source: DataKeySource) => Boolean(source.configured || source.file);

/** The key, or null when there is none yet. A damaged one is an error, never replaced. */
export async function loadDataKey(source: DataKeySource): Promise<Buffer | null> {
  if (source.configured) {
    const key = keyFromSetting(source.configured);
    if (!key) throw invalid('HUB_DATA_KEY');
    return key;
  }
  if (!source.file) return null;
  const text = await readFile(source.file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (text === null) return null;
  const key = decodeDataKey(text.trim());
  if (!key) throw invalid('The hub data key file');
  return key;
}

export async function saveDataKey(source: DataKeySource, key: Uint8Array): Promise<void> {
  if (source.configured || !source.file) return;
  const path = resolve(source.file);
  await mkdir(dirname(path), { recursive: true });
  await replaceFile(path, `${encodeDataKey(key)}\n`);
}

export async function loadOrMakeDataKey(source: DataKeySource): Promise<Buffer> {
  const known = await loadDataKey(source);
  if (known) return known;
  const made = randomBytes(DATA_KEY_BYTES);
  await saveDataKey(source, made);
  return made;
}

/** The recovery key's public half says whose copy it is, so a new recovery key is noticed. */
const sealedKeySchema = z.object({
  version: z.literal(1),
  recipient: z.string().min(1),
  sealedKey: z.string().min(1),
});

async function readSealedKey(dataDir: string): Promise<z.infer<typeof sealedKeySchema> | null> {
  const text = await readFile(hubPaths(dataDir).sealedKey, 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    },
  );
  if (text === null) return null;
  try {
    return sealedKeySchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * Keeps the copy that the recovery key opens, checked. Written again only for another recovery key,
 * or `always`: before a switch, since an earlier try may have sealed a data key that is lost.
 */
export async function sealDataKey(
  dataDir: string,
  key: Uint8Array,
  recipient: string,
  { always = false } = {},
): Promise<void> {
  if (!always && (await readSealedKey(dataDir))?.recipient === recipient) return;
  const sealed = await encryptBackup(key, recipient);
  const opened = await sealed.reopen(sealed.file);
  if (!Buffer.from(opened).equals(key)) {
    throw new AppError('hub_encrypt_failed', 'The copy of the data key did not open');
  }
  const sealedKey = Buffer.from(sealed.file).toString('base64');
  await replaceFile(
    hubPaths(dataDir).sealedKey,
    `${JSON.stringify({ version: 1, recipient, sealedKey })}\n`,
  );
}

/** The key, opened with a recovery key: for when the hub's own copy is lost. */
export async function unsealDataKey(dataDir: string, keys: RecoveryKey[]): Promise<Buffer> {
  const sealed = await readSealedKey(dataDir);
  if (!sealed || keys.length === 0) {
    throw new ValidationError(
      'hub_data_needs_recovery_key',
      'The hub’s data is encrypted and its key is missing. Your recovery key opens it',
    );
  }
  const file = new Uint8Array(Buffer.from(sealed.sealedKey, 'base64'));
  return Buffer.from(await decryptBackup(file, keys));
}
