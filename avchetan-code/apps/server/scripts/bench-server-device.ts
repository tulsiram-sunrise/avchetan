/**
 * Measures the server's own device (ADR-0021) on a whole history: how long it takes to catch up
 * at a start, and how much memory it holds after (docs/roadmap.md#v070--faster-and-clearer-answers,
 * Day 1; measured again after Day 2 keeps its copy on disk). Dev only.
 *
 *   pnpm --filter @avchetan/server bench:server-device [--db <path>] [--hub <folder>] [--starts 2]
 *     [--on-disk]
 *
 * `--db` is a seeded demo database (`pnpm --filter @avchetan/desktop demo:seed`); by default the
 * 50,000-entry one kept at `%APPDATA%\app.avchetan.demo-50k`. A copy of it pushes everything to a
 * PGlite hub first, as in bench-sync. `--hub` keeps that hub folder: a later run with the same
 * folder skips the push (its first line says so), so before and after compare the same hub.
 *
 * Then the device starts `--starts` times, each as a server restart does: open, catch up, report
 * the time and the process's memory (after a GC), stop. Run with `--expose-gc` (the script does)
 * so the memory numbers aren't garbage waiting to be collected. `--on-disk` keeps the device's
 * copy in a file (SERVER_DEVICE_FILE, from v0.7.0) for the whole run, as the hubs now do, so the
 * first start pulls everything and later starts only catch up.
 */
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { LlmDeps } from '@avchetan/core';
import { openClientStore, rawLogs } from '@avchetan/db/sqlite';
import { createNodeSqliteExecutor } from '@avchetan/db/testing';
import { createMonotonicClock, type HttpFetch } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import { createSyncEngine, loadSyncStatus, pairWithSetupSecret } from '@avchetan/sync';
import { decodeKey, encodeKey, newKeyPair, publicKeyOf } from '@avchetan/sync/protocol';
import { createApp } from '../src/app';
import { loadServerIdentity } from '../src/auth';
import { openPglite } from '../src/db/client';
import { openServerDevice } from '../src/fallback/server-device';

const TOKEN = 'bench-token-that-is-long-enough-to-pass-the-check';
const URL = 'https://hub.bench';
/** The hub key is kept beside a kept hub folder, so its devices stay paired across runs. */
const HUB_KEY_FILE = 'bench-hub-key.txt';

const { values: args } = parseArgs({
  options: {
    db: { type: 'string' },
    hub: { type: 'string' },
    starts: { type: 'string', default: '2' },
    'on-disk': { type: 'boolean', default: false },
  },
});
const source = args.db ?? join(process.env.APPDATA ?? '', 'app.avchetan.demo-50k', 'avchetan.db');
const starts = Number(args.starts);

const out = (line: string) => process.stdout.write(`${line}\n`);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

function memory() {
  (globalThis as { gc?: () => void }).gc?.();
  const { rss, heapUsed } = process.memoryUsage();
  return { rss, heapUsed };
}

/** This bench organizes nothing and asks nothing: the device only syncs. */
const noLlm: LlmDeps = {
  resolveModel: () => {
    throw new Error('the bench uses no model');
  },
  recordRun: async () => {},
};

async function main() {
  if (!existsSync(source)) {
    throw new Error(`No demo database at ${source}; seed one with demo:seed, or pass --db`);
  }
  if (!(globalThis as { gc?: unknown }).gc) out('note: no --expose-gc, memory includes garbage');
  const work = mkdtempSync(join(tmpdir(), 'avchetan-bench-device-'));
  const hubFolder = args.hub ?? join(work, 'hub');
  const keyFile = join(hubFolder, HUB_KEY_FILE);
  const keptHub = existsSync(keyFile);
  try {
    const database = await openPglite(hubFolder);
    const clock = createMonotonicClock();
    await database.migrate(() => clock.now());
    const identity = await loadServerIdentity(database.db, TOKEN);
    const hubKey = keptHub
      ? (() => {
          const secretKey = decodeKey(readFileSync(keyFile, 'utf8').trim());
          if (!secretKey) throw new Error(`${keyFile} doesn't hold a key; delete the folder`);
          return { secretKey, publicKey: publicKeyOf(secretKey) };
        })()
      : newKeyPair();
    const app = createApp({
      db: database.db,
      identity,
      hubKey,
      clock,
      version: 'bench',
      profile: 'hub',
      deviceLimits: false,
    });
    const fetch: HttpFetch = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));

    if (keptHub) {
      out(`hub: kept at ${hubFolder}, no push`);
    } else {
      const copy = join(work, 'device.db');
      copyFileSync(source, copy);
      for (const suffix of ['-wal', '-shm']) {
        if (existsSync(source + suffix)) copyFileSync(source + suffix, copy + suffix);
      }
      const { raw, executor } = createNodeSqliteExecutor(copy);
      const store = await openClientStore({ executor });
      const secrets = new MemorySecretStore();
      const device = { name: 'Bench PC', platform: 'windows', extractionMode: 'self' } as const;
      await pairWithSetupSecret(
        { store, fetch, secrets, device },
        {
          url: URL,
          hubPublicKey: encodeKey(hubKey.publicKey),
          secret: TOKEN,
          trustLocalNetwork: false,
        },
      );
      const engine = createSyncEngine({
        store,
        fetch,
        secrets,
        network: new FakeNetworkMonitor(),
        scheduler: new ManualScheduler(),
        device,
      });
      const began = performance.now();
      await engine.syncNow();
      out(`hub: filled from ${source} in ${seconds(performance.now() - began)}`);
      raw.close();
      writeFileSync(keyFile, encodeKey(hubKey.secretKey));
    }

    const before = memory();
    out(`before the device: rss ${mb(before.rss)}, heap ${mb(before.heapUsed)}`);
    for (let start = 1; start <= starts; start++) {
      const began = performance.now();
      const device = await openServerDevice({
        fetch,
        db: database.db,
        serverId: identity.serverId,
        hubPublicKey: hubKey.publicKey,
        ...(args['on-disk'] ? { file: join(work, 'server-device.db') } : {}),
        dataEpoch: identity.dataEpoch,
        models: [],
        graceMinutes: 10,
        llm: noLlm,
        scheduler: new ManualScheduler(),
      });
      await device.engine.syncNow();
      const caughtUpMs = performance.now() - began;
      const status = await loadSyncStatus(device.store);
      const entries = await device.store.db.$count(rawLogs);
      const after = memory();
      out(
        `start ${start}: caught up in ${seconds(caughtUpMs)} (${entries} entries, state ${status.state});` +
          ` rss ${mb(after.rss)} (+${mb(after.rss - before.rss)}), heap ${mb(after.heapUsed)}`,
      );
      device.stop();
    }
    await database.close();
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
