import { hkdfSync } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { serverMeta } from '@avchetan/db/pg';
import { AppError } from '@avchetan/shared';
import {
  decodeKey,
  encodeKey,
  type KeyPair,
  newKeyPair,
  publicKeyOf,
} from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import type { ServerDb } from './db/client';

/** Where the hub's key came from, for the start-up log line (never the key). */
export type HubKeySource = 'env' | 'file' | 'made';

export type HubKey = KeyPair & { source: HubKeySource };

function keyPair(secret: Uint8Array): KeyPair {
  return { secretKey: secret, publicKey: publicKeyOf(secret) };
}

/**
 * The hub's X25519 key pair (ADR-0035). The desktop hub keeps it in Windows Credential Manager
 * and passes it as `HUB_SECRET_KEY`; a server set up by hand can do the same. Without it, the
 * key is read from `file`, or made on the first start and saved there, readable by its owner
 * only, as `SYNC_TOKEN_FILE` is for the token: in Docker that is the `/secrets` volume, outside
 * the data that snapshots carry. Never kept in the database, and never logged.
 */
export async function loadHubKey(options: {
  configured: string | undefined;
  file: string;
  random?: (length: number) => Uint8Array;
}): Promise<HubKey> {
  if (options.configured) {
    const secret = secretFromSetting(options.configured.trim());
    if (!secret) {
      throw new AppError(
        'hub_key_invalid',
        `HUB_SECRET_KEY is not a key: use ${KEY_TEXT_LENGTH} characters, or at least ${MIN_GENERATED_LENGTH} random ones`,
      );
    }
    return { ...keyPair(secret), source: 'env' };
  }
  const path = resolve(options.file);
  const saved = await readKeyFile(path);
  if (saved) return { ...keyPair(saved), source: 'file' };

  const made = newKeyPair(options.random);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${encodeKey(made.secretKey)}\n`, { mode: 0o600 });
  // `mode` only applies to a new file. On Windows the bits do nothing; the file sits in the
  // user's own folder there.
  await chmod(path, 0o600);
  return { ...made, source: 'made' };
}

/** A key as Avchetan writes it: 32 bytes in base64url. */
const KEY_TEXT_LENGTH = 43;
/** Render's **Generate** makes 256 random bits as base64 (44 characters); 32 is the floor. */
const MIN_GENERATED_LENGTH = 32;

/**
 * `HUB_SECRET_KEY` as Avchetan writes it (the desktop app, the guides), or any long random value
 * a host made, such as Render's **Generate**: the key is then derived from it with HKDF-SHA256,
 * so the same value always gives the same key. A short value is refused, never stretched.
 */
function secretFromSetting(value: string): Uint8Array | null {
  if (value.length === KEY_TEXT_LENGTH) return decodeKey(value);
  if (value.length < MIN_GENERATED_LENGTH) return null;
  return new Uint8Array(hkdfSync('sha256', value, '', 'avchetan hub secret key v1', 32));
}

async function readKeyFile(path: string): Promise<Uint8Array | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const secret = decodeKey(text.trim());
  // A damaged key file must not be replaced silently: every paired device would stop working.
  if (!secret) throw new AppError('hub_key_invalid', `The hub key file ${path} is damaged`);
  return secret;
}

/**
 * Records the hub's public key next to its identity. `changed` means devices paired before hold
 * another key and must pair again (the key was replaced, or the data moved to another hub).
 */
export async function recordHubPublicKey(
  db: ServerDb,
  serverId: string,
  publicKey: Uint8Array,
): Promise<'first' | 'same' | 'changed'> {
  const encoded = encodeKey(publicKey);
  const [row] = await db
    .select({ hubPublicKey: serverMeta.hubPublicKey })
    .from(serverMeta)
    .where(eq(serverMeta.serverId, serverId));
  if (row?.hubPublicKey === encoded) return 'same';
  await db
    .update(serverMeta)
    .set({ hubPublicKey: encoded })
    .where(eq(serverMeta.serverId, serverId));
  return row?.hubPublicKey ? 'changed' : 'first';
}
