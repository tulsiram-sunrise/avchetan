import { checkModels } from '@avchetan/core';
import { type Clock, createLogger, toAppError } from '@avchetan/shared';
import { ApiError } from '../api-error';
import { type AppDeps, createApp } from '../app';
import type { ServerIdentity } from '../auth';
import { createHubCommand } from '../commands/hub-command';
import { createHubPlan } from '../commands/hub-plan';
import { createHubTeach } from '../commands/hub-teach';
import type { ServerDb } from '../db/client';
import { enqueueEmbedJobs, rawLogsTouchedBy } from '../embeddings/jobs';
import type { ServerEnv } from '../env';
import { countLongWaiting } from '../fallback/left-waiting';
import { secretsFromEnv } from '../from-env';
import type { HubKey } from '../hub-key';
import { pairingUrls } from '../pairing';
import { socketAddress } from '../socket-address';
import type { ServerModels } from './models';
import type { Workers } from './workers';

const log = createLogger('server');

/** Waiting this long past the grace period, an entry is one the hub should have organized. */
const WAITING_LONG_AFTER_GRACE_MINUTES = 60;

type ServerAppDeps = {
  env: ServerEnv;
  db: ServerDb;
  identity: ServerIdentity;
  hubKey: HubKey;
  clock: Clock;
  version: string;
  models: ServerModels;
  /** Filled in once the app is up (start/workers.ts); until then the routes say so. */
  workers: Workers;
  onRecoveryKey: AppDeps['onRecoveryKey'];
  onAccessChanged: AppDeps['onAccessChanged'];
};

const starting = (code: string) => new ApiError(503, code, 'The server is still starting');

/** The HTTP app, wired to the hub's models and to the workers started after it. */
export function createServerApp(deps: ServerAppDeps) {
  const { env, db, identity, hubKey, clock, version, models, workers } = deps;
  const { analysis, organizing, search, checked, llm } = models;
  return createApp({
    onRecoveryKey: deps.onRecoveryKey,
    onAccessChanged: deps.onAccessChanged,
    clientAddress: socketAddress,
    db,
    identity,
    clock,
    version,
    profile: env.SERVER_PROFILE,
    hubKey,
    pairing: {
      urls: () =>
        pairingUrls({ port: env.PORT, bindHost: env.BIND_HOST, configured: env.PAIRING_URLS }),
    },
    onPush: (deviceId, acked) => {
      const { device, embedder } = workers;
      if (device && deviceId !== device.store.deviceId) device.wake();
      if (!embedder) return;
      rawLogsTouchedBy(db, acked)
        .then((ids) => enqueueEmbedJobs(db, ids))
        .then(embedder.wake)
        .catch((error) => log.warn('could not queue embeddings', { code: toAppError(error).code }));
    },
    ...(search ? { search } : {}),
    ...(organizing.length > 0
      ? {
          organizing: async () =>
            workers.device
              ? {
                  waitingLong: await countLongWaiting(
                    db,
                    env.FALLBACK_GRACE_MINUTES + WAITING_LONG_AFTER_GRACE_MINUTES,
                  ),
                  serverDevice: await workers.device.syncHealth(),
                }
              : null,
        }
      : {}),
    ...(checked.length > 0
      ? {
          checkAi: () =>
            checkModels(checked, { fetch: globalThis.fetch, secrets: secretsFromEnv(env) }),
        }
      : {}),
    ...(analysis
      ? {
          ask: (request, onText, abortSignal) => {
            if (!workers.ask) throw starting('ask_unavailable');
            return workers.ask(request, onText, abortSignal);
          },
          command: createHubCommand({ model: analysis, llm }),
          teach: createHubTeach({ model: analysis, llm }),
          plan: createHubPlan({ model: analysis, llm }),
          brief: (request) => {
            if (!workers.brief) throw starting('brief_unavailable');
            return workers.brief(request);
          },
        }
      : {}),
  });
}
