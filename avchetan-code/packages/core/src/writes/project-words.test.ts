import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { recognitionWordsOf } from '../context/recognition-words';
import { matchRules, ruleOutcome } from '../context/rules';
import { runWrite, type WriteContext } from './actions';

async function setup() {
  const { store } = await openTestStore();
  const context: WriteContext = { store, today: () => '2026-12-24', textSource: 'desktop_text' };
  const create = (name: string) => store.write((tx) => store.repos.projects.create(tx, { name }));
  return { store, context, create };
}

describe('project.setRecognitionWords', () => {
  it('stores each word as an any-app rule, and saving again changes only what changed', async () => {
    const { store, context, create } = await setup();
    const project = await create('Avchetan');

    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['avchetan', ' Avchetan-App ', 'AVCHETAN'],
    });
    const first = await store.repos.contextRules.list(store.db);
    expect(first.map((rule) => [rule.appPattern, rule.titlePattern, rule.projectId])).toEqual([
      ['*', 'avchetan', project.id],
      ['*', 'Avchetan-App', project.id],
    ]);

    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['avchetan', 'avc-site'],
    });
    const rules = await store.repos.contextRules.list(store.db);
    expect(recognitionWordsOf(rules, project.id)).toEqual(['avchetan', 'avc-site']);
    // The kept word is the same rule, not a new one.
    expect(rules[0]?.id).toBe(first[0]?.id);
  });

  it('gives the project to any app whose title has the word', async () => {
    const { store, context, create } = await setup();
    const project = await create('Client site');
    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['client-site'],
    });

    const rules = await store.repos.contextRules.listEnabled(store.db);
    for (const app of ['Code.exe', 'chrome.exe', 'WindowsTerminal.exe']) {
      const window = { app, app_name: app, window_title: 'PR #12 · Client-Site · GitHub' };
      expect(ruleOutcome(matchRules(window, rules)).projectId).toBe(project.id);
    }
  });

  it('turns a word on again when it was turned off under Settings → Rules', async () => {
    const { store, context, create } = await setup();
    const project = await create('Avchetan');
    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['avchetan'],
    });
    const [rule] = await store.repos.contextRules.list(store.db);
    await store.write((tx) => store.repos.contextRules.setEnabled(tx, rule?.id ?? '', false));

    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['avchetan'],
    });
    expect(await store.repos.contextRules.listEnabled(store.db)).toHaveLength(1);
  });

  it('refuses a word another project has, and a word too short', async () => {
    const { store, context, create } = await setup();
    const first = await create('Engineering');
    const second = await create('Client site');
    await runWrite(context, 'project.setRecognitionWords', {
      projectId: first.id,
      words: ['client'],
    });

    await expect(
      runWrite(context, 'project.setRecognitionWords', {
        projectId: second.id,
        words: ['CLIENT'],
      }),
    ).rejects.toMatchObject({
      code: 'duplicate_name',
      message: expect.stringContaining('Engineering'),
    });
    await expect(
      runWrite(context, 'project.setRecognitionWords', { projectId: second.id, words: ['cs'] }),
    ).rejects.toMatchObject({ code: 'invalid_name' });
    expect(await store.repos.contextRules.list(store.db)).toHaveLength(1);
  });

  it('leaves other rules alone', async () => {
    const { store, context, create } = await setup();
    const project = await create('Avchetan');
    await store.write((tx) =>
      store.repos.contextRules.create(tx, {
        appPattern: 'Code.exe',
        titlePattern: null,
        projectId: project.id,
        tagPaths: [],
        enabled: true,
      }),
    );

    await runWrite(context, 'project.setRecognitionWords', { projectId: project.id, words: [] });
    expect(await store.repos.contextRules.list(store.db)).toHaveLength(1);
  });
});
