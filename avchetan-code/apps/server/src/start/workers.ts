import type { BriefRunner } from '@avchetan/core';
import { type Clock, createLogger, type Loop, TimerScheduler } from '@avchetan/shared';
import { MAX_SEARCH_RESULTS } from '@avchetan/sync/protocol';
import type { Hono } from 'hono';
import { createHubAsk, type HubAsk } from '../ask/hub-ask';
import type { ServerIdentity } from '../auth';
import { createHubBrief, type HubBrief } from '../brief/hub-brief';
import type { ServerDb } from '../db/client';
import { createEmbedder, type Embedder } from '../embeddings/embedder';
import { searchLogs } from '../embeddings/search';
import type { ServerEnv } from '../env';
import { removeReadableCopy } from '../fallback/device-copy';
import { openServerDevice, type ServerDevice } from '../fallback/server-device';
import type { HubKey } from '../hub-key';
import { createScreenTimePurge, retireServerDevice } from '../sync/purge-screen-time';
import type { ServerModels } from './models';

const log = createLogger('server');

/** What runs beside the routes. Each stays null until started, or when it has no model. */
export type Workers = {
  device: ServerDevice | null;
  embedder: Embedder | null;
  ask: HubAsk | null;
  brief: HubBrief | null;
  briefRunner: BriefRunner | null;
  purge: Loop | null;
};

export const noWorkers = (): Workers => ({
  device: null,
  embedder: null,
  ask: null,
  brief: null,
  briefRunner: null,
  purge: null,
});

type StartDeps = {
  env: ServerEnv;
  db: ServerDb;
  /** Set when the hub's data is encrypted: its device's copy then is too. */
  copyKey?: Uint8Array | undefined;
  identity: ServerIdentity;
  hubKey: HubKey;
  clock: Clock;
  models: ServerModels;
  /** The server's device syncs through the app itself, without the network. */
  app: Pick<Hono, 'fetch'>;
};

/** The daily purge of deleted screen time, which waits for the server's own device only if it runs. */
async function startPurge(workers: Workers, { db, identity, clock }: StartDeps): Promise<void> {
  const { serverId } = identity;
  if (!workers.device) await retireServerDevice(db, serverId, clock.now());
  workers.purge = createScreenTimePurge({ db, serverId, clock, scheduler: new TimerScheduler() });
  workers.purge.start();
  void workers.purge.wake();
}

/** Starts the server's device (organizing, answers, the brief), the purge and the embedder into `workers`. */
export async function startWorkers(workers: Workers, deps: StartDeps): Promise<void> {
  const { env, db, copyKey, identity, hubKey, models, app } = deps;
  const { analysis, organizing, search, embedding, resolveEmbedding, llm } = models;
  if (copyKey && env.SERVER_DEVICE_FILE) removeReadableCopy(env.SERVER_DEVICE_FILE);
  if (organizing.length === 0) {
    log.info('not organizing entries', {
      reason: env.FALLBACK_EXTRACTION_ENABLED ? 'no_extraction_provider' : 'disabled',
    });
  }
  if (!analysis) log.info('not answering questions', { reason: 'no_analysis_provider' });

  // The server's device organizes entries, answers questions, or both.
  if (organizing.length > 0 || analysis) {
    const device = await openServerDevice({
      fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
      db,
      serverId: identity.serverId,
      dataEpoch: identity.dataEpoch,
      file: env.SERVER_DEVICE_FILE,
      copyKey,
      hubPublicKey: hubKey.publicKey,
      models: organizing,
      graceMinutes: env.FALLBACK_GRACE_MINUTES,
      learnFromCorrections: env.EXTRACTION_LEARN_FROM_CORRECTIONS,
      llm,
    });
    workers.device = device;
    device.start();
    if (analysis) {
      workers.ask = createHubAsk({
        device,
        model: analysis,
        llm,
        searchHistory: search
          ? async ({ query, from, to }) =>
              searchLogs(db, {
                vector: await search.embed(query),
                model: search.model,
                limit: MAX_SEARCH_RESULTS,
                from,
                to,
              })
          : undefined,
      });
      const brief = createHubBrief({
        db,
        device,
        model: analysis,
        llm,
        graceMinutes: env.BRIEF_GRACE_MINUTES,
      });
      workers.brief = brief.handle;
      workers.briefRunner = brief.runner;
      brief.runner.start();
    }
  }
  await startPurge(workers, deps);

  if (embedding && resolveEmbedding) {
    workers.embedder = createEmbedder({
      db,
      model: embedding,
      resolveModel: resolveEmbedding,
      scheduler: new TimerScheduler(),
    });
    await workers.embedder.start();
  } else {
    log.info('search by meaning is off', { reason: 'no_embedding_provider' });
  }
}

/** Resolves once the server's device has saved its copy. */
export async function stopWorkers(workers: Workers): Promise<void> {
  workers.purge?.stop();
  workers.briefRunner?.stop();
  workers.embedder?.stop();
  await workers.device?.stop();
}
