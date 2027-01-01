import type { LlmDeps } from '@avchetan/core';
import { createMonotonicClock } from '@avchetan/shared';
import { commandResponseSchema, newKeyPair, teachResponseSchema } from '@avchetan/sync/protocol';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDeps, createApp } from '../app';
import { loadServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { RawDevice, SETUP_SECRET } from '../test-devices';
import { createHubCommand } from './hub-command';
import { createHubPlan } from './hub-plan';
import { createHubTeach } from './hub-teach';

const hubKey = newKeyPair();
const NOW = '2026-11-09T10:00:00.000Z';

let database: ServerDatabase;
let prompts: string[];

function mockLlm(reply: string): LlmDeps {
  return {
    resolveModel: async (): Promise<LanguageModel> =>
      new MockLanguageModelV4({
        doGenerate: async (options) => {
          prompts.push(JSON.stringify(options.prompt));
          return {
            content: [{ type: 'text', text: reply }],
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 1, text: 1, reasoning: undefined },
            },
            warnings: [],
          };
        },
      }),
    recordRun: async () => {},
  };
}

/** The hub with this command reader, and a PC paired with it. */
async function appWith(
  command: AppDeps['command'],
  teach?: AppDeps['teach'],
  plan?: AppDeps['plan'],
) {
  const clock = createMonotonicClock({ source: () => Date.parse(NOW) });
  const identity = await loadServerIdentity(database.db, SETUP_SECRET);
  const app = createApp({
    db: database.db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    ...(command ? { command } : {}),
    ...(teach ? { teach } : {}),
    ...(plan ? { plan } : {}),
  });
  const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(app.fetch(new Request(input, init)));
  const hub = { db: database.db, serverId: identity.serverId, hubKey };
  return RawDevice.paired(hub, fetch, { now: () => clock.now() });
}

async function send(device: RawDevice, body: unknown, route = '/command') {
  const { status, body: reply } = await device.post(route, body);
  return { status, json: async () => reply };
}

beforeEach(async () => {
  prompts = [];
  database = await openTestDatabase();
  await database.migrate(() => NOW);
});

afterEach(() => database.close());

describe('POST /v2/command', () => {
  const model = { provider: 'ollama', model: 'answer-model' } as const;

  it("reads the typed words as a command with the hub's model", async () => {
    const app = await appWith(
      createHubCommand({ model, llm: mockLlm('{"command":"done","text":"plumber"}') }),
    );

    const response = await send(app, {
      input: 'finish the plumber thing',
      examples: [{ input: 'wrap up dentist', command: 'done', text: 'dentist' }],
    });

    expect(response.status).toBe(200);
    expect(commandResponseSchema.parse(await response.json())).toEqual({
      command: 'done',
      text: 'plumber',
    });
    // Only the typed words and earlier readings reach the model.
    expect(prompts.join()).toContain('finish the plumber thing');
    expect(prompts.join()).toContain('wrap up dentist');
  });

  it('says when the words mean no command', async () => {
    const app = await appWith(
      createHubCommand({ model, llm: mockLlm('{"command":"none","text":""}') }),
    );

    const response = await send(app, { input: 'the weather is nice' });

    expect(await response.json()).toEqual({ command: null, text: '' });
  });

  it('refuses when the hub has no answers model', async () => {
    const response = await send(await appWith(undefined), { input: 'finish it' });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'command_unavailable' } });
  });

  it('refuses empty words', async () => {
    const app = await appWith(createHubCommand({ model, llm: mockLlm('{}') }));

    expect((await send(app, { input: '  ' })).status).toBe(400);
  });
});

describe('POST /v2/plan', () => {
  const words = { input: 'free 10 to 6: report 2h', today: '2026-11-09' };
  const reply = {
    kind: 'day_plan',
    days: [],
    free: [{ from: '10:00', to: '18:00' }],
    items: [
      {
        title: 'report',
        minutes: 120,
        guess: 120,
        at: '',
        until: '',
        part: 'none',
        day: '',
        kind: 'work',
        weekdays: [],
        hours: 'none',
      },
    ],
  };

  it("reads the words with the hub's model", async () => {
    const model = { provider: 'ollama', model: 'answer-model' } as const;
    const plan = createHubPlan({ model, llm: mockLlm(JSON.stringify(reply)) });
    const app = await appWith(undefined, undefined, plan);
    const response = await send(app, words, '/plan');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(reply);
    expect(prompts.join()).toContain('monday, 2026-11-09');
    expect((await send(app, { ...words, input: ' ' }, '/plan')).status).toBe(400);
    expect((await send(app, { ...words, today: 'today' }, '/plan')).status).toBe(400);
  });

  it('refuses without a model', async () => {
    const response = await send(await appWith(undefined), words, '/plan');
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'plan_needs_model' } });
  });
});

describe('POST /v2/teach', () => {
  const model = { provider: 'ollama', model: 'answer-model' } as const;
  const reply = {
    kind: 'command',
    reason: '',
    name: 'bug',
    steps: [{ do: 'add_task', text: 'Fix: {words}', list: 'none', day: 'none', tag: '' }],
    shortcut: null,
  };
  const teacher = (answer: unknown) =>
    createHubTeach({ model, llm: mockLlm(JSON.stringify(answer)) });

  it("turns a wish into a recipe with the hub's model", async () => {
    const app = await appWith(undefined, teacher(reply));
    const response = await send(app, { input: '/bug adds a task to fix it' }, '/teach');
    expect(response.status).toBe(200);
    expect(teachResponseSchema.parse(await response.json())).toEqual(reply);
    expect(prompts.join()).toContain('/bug adds a task to fix it');
  });

  it('refuses an answer with a step Avchetan doesn’t have, after one more try', async () => {
    const bad = { ...reply, steps: [{ ...reply.steps[0], do: 'send_email' }] };
    const app = await appWith(undefined, teacher(bad));
    const response = await send(app, { input: 'email me' }, '/teach');
    expect(await response.json()).toMatchObject({ error: { code: 'llm_invalid_output' } });
    expect(prompts).toHaveLength(2);
  });

  it('refuses without a model, and a wish that is empty or too long', async () => {
    const none = await send(await appWith(undefined), { input: 'x' }, '/teach');
    expect(none.status).toBe(503);
    expect(await none.json()).toMatchObject({ error: { code: 'teach_needs_model' } });
    const app = await appWith(undefined, teacher(reply));
    expect((await send(app, { input: ' ' }, '/teach')).status).toBe(400);
    expect((await send(app, { input: 'a'.repeat(501) }, '/teach')).status).toBe(400);
  });
});
