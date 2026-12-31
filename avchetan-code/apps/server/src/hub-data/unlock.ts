import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { createLogger, toAppError } from '@avchetan/shared';
import type { RecoveryKey } from '@avchetan/sync';
import { recoveryKeysIn } from '../backups/restore';
import { checkDataFolder } from '../db/encrypted/encrypted-filesystem';
import { type DataKeySource, loadDataKey, saveDataKey } from './data-key';
import { hubFolderState, hubPaths } from './folder';
import { keyFromRecovery } from './open-hub';

const log = createLogger('hub-data');

export type UnlockResult = 'opened' | 'opens_already' | 'not_encrypted' | 'setting_is_another';

/**
 * Puts the key of a hub's encrypted data back with a recovery key, when the hub's own copy is lost
 * or damaged; `askForKeys` is called only then. Only reads the data folder, so it can run beside a hub that keeps trying to start.
 */
export async function unlockHub(
  dataDir: string,
  keySource: DataKeySource,
  askForKeys: () => Promise<RecoveryKey[]>,
): Promise<UnlockResult> {
  if (hubFolderState(dataDir) !== 'encrypted') return 'not_encrypted';
  const known = await loadDataKey(keySource).catch((error) => {
    // A damaged key is what this repairs.
    log.debug('data key not read', { code: toAppError(error).code });
    return null;
  });
  if (known && checkDataFolder(hubPaths(dataDir).encrypted, known) !== 'wrong_key') {
    return 'opens_already';
  }
  const key = await keyFromRecovery(dataDir, await askForKeys());
  if (keySource.configured) return 'setting_is_another';
  await saveDataKey(keySource, key);
  return 'opened';
}

const RESULTS: Record<UnlockResult, string> = {
  opened: 'The hub’s data is unlocked. The hub opens it at its next start.',
  opens_already: 'Nothing to do: the hub already has the key to its data.',
  not_encrypted: 'Nothing to do: the hub’s data is not encrypted.',
  setting_is_another:
    'That recovery key is right, but HUB_DATA_KEY is set to another key. Remove HUB_DATA_KEY from the settings and run this again.',
};

/** Reads lines until one is a recovery key. Typed or pasted, it isn't shown. */
async function askForRecoveryKey(): Promise<RecoveryKey[]> {
  const typed = Boolean(process.stdin.isTTY);
  if (typed) process.stdout.write('Paste your recovery key and press Enter (it is not shown):\n');
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: hidden, terminal: typed });
  try {
    for await (const line of lines) {
      const keys = recoveryKeysIn(line);
      if (keys.length > 0) return keys;
      if (typed && line.trim()) process.stdout.write('That is not a recovery key. Try again:\n');
    }
    return [];
  } finally {
    lines.close();
  }
}

/** `node server.mjs unlock` in Docker, `pnpm … unlock:hub` from the source. Returns the exit code. */
export async function runUnlock(dataDir: string, keySource: DataKeySource): Promise<number> {
  try {
    const result = await unlockHub(dataDir, keySource, askForRecoveryKey);
    process.stdout.write(`${RESULTS[result]}\n`);
    return result === 'setting_is_another' ? 1 : 0;
  } catch (error) {
    const { code, message } = toAppError(error);
    process.stderr.write(`Not unlocked (${code}): ${message}\n`);
    return 1;
  }
}
