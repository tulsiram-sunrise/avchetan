import { readFile } from 'node:fs/promises';
import { configureLogging, toAppError } from '@avchetan/shared';
import { recoveryKeysIn, restoreSnapshot } from './backups/restore';
import { hubDataKeySource, loadEnv } from './env';
import { createLineSink } from './log-sink';

/**
 * `pnpm --filter @avchetan/server restore:hub <snapshot file> [recovery key file]`: puts a hub
 * snapshot back into PGLITE_DATA_DIR (docs/user-guide/backup-and-restore.md). An encrypted
 * snapshot needs the file the recovery key was saved as. Messages go straight to the terminal;
 * they hold paths only.
 */
configureLogging({ sink: createLineSink() });

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  configureLogging({ level: env.LOG_LEVEL });
  const file = process.argv[2];
  if (!file) {
    process.stderr.write(
      'Usage: restore:hub <path to hub-YYYY-MM-DD.tar.gz.age> [path to your recovery key file]\n',
    );
    process.exit(2);
  }
  const keyFile = process.argv[3];
  const keys = keyFile ? recoveryKeysIn(await readFile(keyFile, 'utf8')) : [];
  await restoreSnapshot(file, env.PGLITE_DATA_DIR, keys, hubDataKeySource(env));
  process.stdout.write(`Restored into ${env.PGLITE_DATA_DIR}. Start the hub again.\n`);
}

main().catch((error: unknown) => {
  const { code, message } = toAppError(error);
  process.stderr.write(`Restore failed (${code}): ${message}\n`);
  process.exit(1);
});
