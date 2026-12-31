import {
  AppError,
  configureLogging,
  createLogger,
  createMonotonicClock,
  errorFields,
  TimerScheduler,
} from '@avchetan/shared';
import { serve } from '@hono/node-server';
import serverPackage from '../package.json' with { type: 'json' };
import type { ServerIdentity } from './auth';
import { keepHubAccess } from './backups/hub-access';
import { pgDump } from './backups/pg-dump';
import { recoveryKeysIn, restoreSnapshot } from './backups/restore';
import {
  type BackupKind,
  HUB_SNAPSHOTS,
  hubSnapshotToday,
  POSTGRES_DUMPS,
  startServerBackups,
} from './backups/snapshots';
import { openPostgres, type ServerDatabase, type ServerDb } from './db/client';
import { databaseStartupHint, hubDataStartupHint, settingsStartupHint } from './db/startup-hint';
import { loadRecoveryRecipient } from './device-keys';
import { type DatabaseConfig, hubDataKeySource, loadEnv, type ServerEnv } from './env';
import { hubDataLine } from './hub-data/data-state';
import { type HubDatabase, openHub } from './hub-data/open-hub';
import { runUnlock } from './hub-data/unlock';
import { followHubCommands, HUB_READY_LINE } from './hub-input';
import { createLineSink } from './log-sink';
import { loadIdentityAndKey } from './start/identity';
import { serverModelsFromEnv } from './start/models';
import { createServerApp } from './start/server-app';
import { noWorkers, startWorkers, stopWorkers } from './start/workers';

/** The release version (`pnpm version:set`), bundled in at build time. */
const VERSION = serverPackage.version;
const SHUTDOWN_GRACE_MS = 5_000;

// Before anything else, so even a failed env check is one line (src/log-sink.ts).
configureLogging({ sink: createLineSink() });
const log = createLogger('server');

/** What a daily backup copies: the PGlite folder, or a `pg_dump` of Postgres. */
function serverBackupSource(
  config: DatabaseConfig,
  database: ServerDatabase,
): { kind: BackupKind; make: () => Promise<Uint8Array> } {
  if (config.driver === 'postgres') return { kind: POSTGRES_DUMPS, make: () => pgDump(config.url) };
  const { dump } = database;
  if (!dump) throw new AppError('internal', 'This database has no snapshot');
  return {
    kind: HUB_SNAPSHOTS,
    make: async () => new Uint8Array(await (await dump()).arrayBuffer()),
  };
}

type OpenDatabase = {
  database: ServerDatabase;
  copyKey?: Buffer | undefined;
  onRecoveryKey?: HubDatabase['recoveryKeyChanged'];
};

/** Opens and migrates the database, explaining the setup mistakes we know how to fix. */
async function openDatabase(env: ServerEnv, now: () => string): Promise<OpenDatabase> {
  const config = env.database;
  if (config.driver === 'pglite') {
    const { database, copyKey, recoveryKeyChanged } = await openHub({
      dataDir: config.dataDir,
      keySource: hubDataKeySource(env),
      recoveryKeys: recoveryKeysIn(env.RESTORE_RECOVERY_KEYS ?? ''),
      snapshot: (dump, recipient) => hubSnapshotToday(env.BACKUP_DIR, now(), dump, recipient),
      now,
      // Run by the desktop app, which shows it.
      onState: env.SHUTDOWN_ON_STDIN_CLOSE
        ? (state) => process.stdout.write(`${hubDataLine(state)}\n`)
        : undefined,
    }).catch((error: unknown) => {
      const hint = env.SHUTDOWN_ON_STDIN_CLOSE ? null : hubDataStartupHint(error);
      if (hint) log.error('hub data locked', hint);
      throw error;
    });
    return { database, copyKey: copyKey ?? undefined, onRecoveryKey: recoveryKeyChanged };
  }
  try {
    const database = await openPostgres(config.url);
    await database.migrate(now);
    return { database };
  } catch (error) {
    const hint = databaseStartupHint(error);
    if (hint) log.error('database setup problem', hint);
    throw error;
  }
}

/** A server with backups remembers beside them who was removed (backups/hub-access.ts). */
async function followAccess(
  env: ServerEnv,
  {
    db,
    identity,
    onRecoveryKey,
  }: {
    db: ServerDb;
    identity: ServerIdentity;
    onRecoveryKey: OpenDatabase['onRecoveryKey'];
  },
): Promise<(() => Promise<void>) | undefined> {
  if (env.DB_DRIVER !== 'pglite' && !env.BACKUPS_ENABLED) return undefined;
  const before = await loadRecoveryRecipient(db, identity.serverId);
  const changed = await keepHubAccess({ db, identity, dir: env.BACKUP_DIR });
  const recipient = await loadRecoveryRecipient(db, identity.serverId);
  // The data key was sealed for the restored data's older recovery key: seal it for this one.
  if (recipient && recipient !== before) await onRecoveryKey?.(recipient);
  return changed;
}

/** Stops on a signal, or when the desktop app that runs the hub closes its stdin (ADR-0024). */
function stopWhenAsked(env: ServerEnv, stop: () => void): void {
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  if (env.SHUTDOWN_ON_STDIN_CLOSE) {
    // The desktop app runs the hub with a pipe on stdin and closes it to stop the hub. Windows
    // has no SIGTERM for a child, and the pipe also closes if the app itself crashes.
    process.stdin.once('end', stop);
    process.stdin.once('close', stop);
    // It also tells the hub when its log is detailed.
    followHubCommands(process.stdin, env.LOG_LEVEL);
    process.stdin.resume();
  }
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  configureLogging({ level: env.LOG_LEVEL });

  if (process.argv[2] === 'unlock') {
    process.exitCode = await runUnlock(env.PGLITE_DATA_DIR, hubDataKeySource(env));
    return;
  }

  if (env.RESTORE_SNAPSHOT) {
    // The desktop app's hub restores this way: its program is this one file (ADR-0024).
    await restoreSnapshot(
      env.RESTORE_SNAPSHOT,
      env.PGLITE_DATA_DIR,
      recoveryKeysIn(env.RESTORE_RECOVERY_KEYS ?? ''),
      hubDataKeySource(env),
    );
    log.info('snapshot restored');
    return;
  }

  const clock = createMonotonicClock();
  const { database, copyKey, onRecoveryKey } = await openDatabase(env, () => clock.now());
  const { identity, hubKey } = await loadIdentityAndKey(env, database.db);
  const onAccessChanged = await followAccess(env, { db: database.db, identity, onRecoveryKey });
  const models = serverModelsFromEnv(env);
  const workers = noWorkers();
  const app = createServerApp({
    env,
    db: database.db,
    identity,
    hubKey,
    clock,
    version: VERSION,
    models,
    workers,
    onRecoveryKey,
    onAccessChanged,
  });
  const { db } = database;
  await startWorkers(workers, { env, db, copyKey, identity, hubKey, clock, models, app });

  const stopBackups = env.BACKUPS_ENABLED
    ? startServerBackups({
        ...serverBackupSource(env.database, database),
        recipient: () => loadRecoveryRecipient(database.db, identity.serverId),
        dir: env.BACKUP_DIR,
        scheduler: new TimerScheduler(),
        now: () => clock.now(),
      })
    : null;

  const server = serve({ fetch: app.fetch, hostname: env.BIND_HOST, port: env.PORT }, (address) => {
    log.info('listening', {
      port: address.port,
      driver: env.DB_DRIVER,
      profile: env.SERVER_PROFILE,
    });
    // Run by the desktop app: tell it the hub is up.
    if (env.SHUTDOWN_ON_STDIN_CLOSE) process.stdout.write(`${HUB_READY_LINE}\n`);
  });

  let stopping = false;
  stopWhenAsked(env, () => {
    if (stopping) return;
    stopping = true;
    log.info('shutting down');
    const saved = stopWorkers(workers);
    stopBackups?.();
    let closed = false;
    const closeDatabase = () => {
      if (closed) return;
      closed = true;
      void Promise.allSettled([saved, database.close()]).finally(() => process.exit(0));
    };
    // A request held open, such as an answer still streaming, mustn't keep the database open.
    const timer = setTimeout(() => {
      if ('closeAllConnections' in server) server.closeAllConnections();
      closeDatabase();
    }, SHUTDOWN_GRACE_MS);
    server.close(() => {
      clearTimeout(timer);
      closeDatabase();
    });
  });
}

main().catch((error: unknown) => {
  const hint = settingsStartupHint(error);
  if (hint) log.error('settings problem', hint);
  // The code only: a message can carry a connection string or a key.
  log.error('startup failed', errorFields(error));
  process.exit(1);
});
