import { MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { MODEL_PRESETS } from '../src/models/presets';
import { modelConfigSchema } from '../src/providers/config';
import { apiKeySecretName, createModel } from '../src/providers/registry';
import { interpretTeach } from '../src/teach/interpret';

/**
 * Wishes read by a real model. Manual only, never in CI: `pnpm test:live test/teach.live.ts` in
 * packages/core, with Ollama running, or LLM_EVAL_PROVIDER=groq and GROQ_API_KEY.
 * LLM_EVAL_MODEL picks another model.
 */
const provider = process.env.LLM_EVAL_PROVIDER === 'groq' ? 'groq' : 'ollama';
const secrets = new MemorySecretStore();
const key = process.env.GROQ_API_KEY;
const config = modelConfigSchema.parse({
  provider,
  model:
    process.env.LLM_EVAL_MODEL ??
    MODEL_PRESETS.find((preset) => preset.provider === provider)?.analysisModel,
});

const CASES: { wish: string; expected: object }[] = [
  {
    wish: 'when I write coffee, log a coffee break of 10 minutes under personal',
    expected: {
      kind: 'shortcut',
      name: 'coffee',
      shortcut: { category: 'personal', numbers: [{ key: 'duration_min', value: 10 }] },
    },
  },
  {
    wish: 'run means I ran 5 km',
    expected: {
      kind: 'shortcut',
      name: 'run',
      shortcut: { numbers: [{ key: 'distance_km', value: 5 }] },
    },
  },
  {
    wish: 'make /leaving log "Left the office" and add a task to pack lunch tomorrow, then sync',
    expected: {
      kind: 'command',
      name: 'leaving',
      steps: [{ do: 'log' }, { do: 'add_task', day: 'tomorrow' }, { do: 'sync' }],
    },
  },
  {
    wish: '/idea should save what I type after it as an entry tagged idea',
    expected: {
      kind: 'command',
      name: 'idea',
      steps: [{ do: 'log', text: expect.stringContaining('{words}') }],
    },
  },
  {
    wish: 'a command weekly that shows my overdue tasks, what I am waiting for from others and the entries of the last week',
    expected: {
      kind: 'command',
      name: 'weekly',
      steps: [
        { do: 'show', list: 'tasks_overdue' },
        { do: 'show', list: 'waiting_on' },
        { do: 'show', list: 'entries', day: 'last_7_days' },
      ],
    },
  },
  { wish: 'text my sister every morning at 8', expected: { kind: 'none' } },
  { wish: 'move all my overdue tasks to tomorrow', expected: { kind: 'none' } },
];

describe.runIf(provider === 'ollama' || key)('teaching with a real model', () => {
  it.each(CASES)('$wish', { timeout: 240_000 }, async ({ wish, expected }) => {
    if (key) await secrets.set(apiKeySecretName(provider), key);
    const reply = await interpretTeach(wish, [config], {
      resolveModel: (model) => createModel(model, { fetch, secrets }),
      recordRun: async () => {},
    });
    expect(reply).toMatchObject(expected);
  });
});
