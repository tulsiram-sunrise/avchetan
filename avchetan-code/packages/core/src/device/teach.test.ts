import { seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore, writeRawSetting } from '@avchetan/db/testing';
import type { TeachReply } from '@avchetan/shared';
import { FakeNetworkMonitor, MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it, vi } from 'vitest';
import { MODEL_SLOTS_SETTING, saveAnalysisMode } from '../extraction/settings';
import type { DeviceDeps } from './device-deps';
import type { HubClient } from './hub-client';
import { teach } from './teach';

const WISH = 'when I type gym, log a workout under health';
const REPLY: TeachReply = {
  kind: 'shortcut',
  reason: '',
  name: 'gym',
  steps: [],
  shortcut: { title: 'Workout', category: 'health', project: '', tags: [], numbers: [] },
};

async function device(options: { slots?: object; mode?: 'hub'; online?: boolean; reply?: object }) {
  const { store } = await openTestStore();
  if (options.slots) await writeRawSetting(store, MODEL_SLOTS_SETTING.key, options.slots);
  if (options.mode) await saveAnalysisMode(store, options.mode);
  const reply = options.reply ?? REPLY;
  const answer = {
    id: 'x',
    object: 'chat.completion',
    created: 1,
    model: 'local-model',
    choices: [
      {
        index: 0,
        finish_reason: 'stop',
        message: { role: 'assistant', content: JSON.stringify(reply) },
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  };
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(answer));
  const hubTeach = vi.fn<HubClient['teach']>(async () => reply as TeachReply);
  const deps: DeviceDeps = {
    store,
    platform: {
      fetch,
      secrets: new MemorySecretStore(),
      network: new FakeNetworkMonitor(options.online ?? true),
    },
    hub: { teach: hubTeach } as unknown as HubClient,
    timeZone: () => 'UTC',
    words: { device: 'PC', modelsPlace: 'Settings → AI → AI models' },
  };
  return { deps, store, fetch, hubTeach };
}

const local = {
  extraction: {
    provider: 'openai_compatible',
    model: 'local-model',
    baseUrl: 'http://127.0.0.1:1/v1',
  },
};

describe('teach', () => {
  it('sends the wish, and never an entry, task, category or project', async () => {
    const { deps, store, fetch } = await device({ slots: local });
    await store.write(async (tx) => {
      const { tasks, projects, categories, rawLogs } = store.repos;
      await tasks.create(tx, { title: 'Zebra errand' });
      await projects.create(tx, { name: 'Walrus plan' });
      await categories.create(tx, { name: 'Otter care', description: '', origin: 'user' });
      await rawLogs.capture(tx, {
        content: 'Badger seen today',
        source: 'desktop_text',
        capturedTz: 'UTC',
      });
    });

    expect(await teach(deps, WISH)).toEqual(REPLY);

    const sent = fetch.mock.calls.map(([, init]) => String(init?.body)).join();
    expect(sent).toContain(WISH);
    expect(sent).toContain('duration_min');
    expect(sent).not.toMatch(/zebra|walrus|otter|badger/i);
    expect(sent).not.toContain(seedCategoryId('health'));
  });

  it('asks the hub when the hub answers, with only the wish', async () => {
    const { deps, fetch, hubTeach } = await device({ mode: 'hub' });
    expect(await teach(deps, WISH)).toEqual(REPLY);
    expect(hubTeach).toHaveBeenCalledWith({ input: WISH });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says what it can’t do, in the AI’s one line', async () => {
    const none = { ...REPLY, kind: 'none', shortcut: null, reason: "Avchetan can't send email." };
    const { deps } = await device({ mode: 'hub', reply: none });
    await expect(teach(deps, 'email Asha')).rejects.toMatchObject({
      code: 'teach_not_possible',
      message: "Avchetan can't send email",
    });
  });

  it('needs a model, or a connection for one that isn’t here', async () => {
    const { deps } = await device({});
    await expect(teach(deps, WISH)).rejects.toMatchObject({ code: 'teach_needs_model' });
    const hub = await device({ mode: 'hub', online: false });
    await expect(teach(hub.deps, WISH)).rejects.toMatchObject({ code: 'llm_unavailable' });
    const cloud = { extraction: { provider: 'groq', model: 'test-model' } };
    const away = await device({ slots: cloud, online: false });
    await expect(teach(away.deps, WISH)).rejects.toMatchObject({ code: 'llm_unavailable' });
  });
});
