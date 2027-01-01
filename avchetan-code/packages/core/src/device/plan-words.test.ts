import { openTestStore, writeRawSetting } from '@avchetan/db/testing';
import type { PlanReply } from '@avchetan/shared';
import { FakeNetworkMonitor, MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it, vi } from 'vitest';
import { MODEL_SLOTS_SETTING, saveAnalysisMode } from '../extraction/settings';
import type { DeviceDeps } from './device-deps';
import type { HubClient } from './hub-client';
import { readPlanWords } from './plan-words';

const TODAY = '2026-10-28';
const WORDS = 'free 10 to 6: report 2h, gym';
const REPLY: PlanReply = {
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
const local = {
  extraction: {
    provider: 'openai_compatible',
    model: 'local-model',
    baseUrl: 'http://127.0.0.1:1/v1',
  },
};

async function device(options: { slots?: object; mode?: 'hub'; reply?: object } = {}) {
  const { store } = await openTestStore();
  if (options.slots) await writeRawSetting(store, MODEL_SLOTS_SETTING.key, options.slots);
  if (options.mode) await saveAnalysisMode(store, options.mode);
  const reply = options.reply ?? REPLY;
  const message = { role: 'assistant', content: JSON.stringify(reply) };
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({
      id: 'x',
      object: 'chat.completion',
      created: 1,
      model: 'local-model',
      choices: [{ index: 0, finish_reason: 'stop', message }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
  const hubPlan = vi.fn<HubClient['plan']>(async () => reply as PlanReply);
  const deps: DeviceDeps = {
    store,
    platform: { fetch, secrets: new MemorySecretStore(), network: new FakeNetworkMonitor(true) },
    hub: { plan: hubPlan } as unknown as HubClient,
    timeZone: () => 'UTC',
    words: { device: 'PC', modelsPlace: 'Settings → AI → AI models' },
  };
  return { deps, store, fetch, hubPlan };
}

describe('reading words for a plan', () => {
  it('sends the words and the date, and never a task, routine, entry or category', async () => {
    const { deps, store, fetch } = await device({ slots: local });
    await store.write(async (tx) => {
      const { tasks, routines, categories, rawLogs } = store.repos;
      await tasks.create(tx, { title: 'Zebra errand', dueDate: TODAY });
      await routines.create(tx, {
        title: 'Walrus hour',
        kind: 'assumed',
        repeatRule: { freq: 'daily', start: '2026-10-01' },
        windowStart: '10:00',
        windowEnd: '11:00',
      });
      await categories.create(tx, { name: 'Otter care', description: '', origin: 'user' });
      await rawLogs.capture(tx, {
        content: 'Badger seen today',
        source: 'desktop_text',
        capturedTz: 'UTC',
      });
    });
    expect(await readPlanWords(deps, WORDS, TODAY)).toMatchObject({
      freeHours: [{ from: 600, to: 1080 }],
      items: [{ title: 'report' }],
    });
    const sent = fetch.mock.calls.map(([, init]) => String(init?.body)).join();
    expect(sent).toContain(WORDS);
    expect(sent).toContain(`wednesday, ${TODAY}`);
    expect(sent).not.toMatch(/zebra|walrus|otter|badger/i);
  });

  it('asks the hub when the hub answers, with only the words and the date', async () => {
    const { deps, fetch, hubPlan } = await device({ mode: 'hub' });
    await readPlanWords(deps, WORDS, TODAY);
    expect(hubPlan).toHaveBeenCalledWith({ input: WORDS, today: TODAY });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says when there is nothing to plan, and when no model is set', async () => {
    const none = await device({
      mode: 'hub',
      reply: { ...REPLY, kind: 'none', free: [], items: [] },
    });
    await expect(readPlanWords(none.deps, 'nice day', TODAY)).rejects.toMatchObject({
      code: 'plan_nothing_found',
    });
    const { deps } = await device();
    await expect(readPlanWords(deps, WORDS, TODAY)).rejects.toMatchObject({
      code: 'plan_needs_model',
    });
  });

  it('refuses a time, length or day that can’t be, after one more try', async () => {
    const [report] = REPLY.items;
    for (const bad of [
      { free: [{ from: '10:00', to: '25:00' }] },
      { days: ['someday'] },
      { items: [{ ...report, minutes: 5000 }] },
    ]) {
      const { deps, fetch } = await device({ slots: local, reply: { ...REPLY, ...bad } });
      await expect(readPlanWords(deps, WORDS, TODAY)).rejects.toMatchObject({
        code: 'llm_invalid_output',
      });
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  });
});
