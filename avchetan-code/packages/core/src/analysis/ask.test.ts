import { askHistory, type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlmDeps, LlmRun } from '../llm/generate-structured';
import type { ModelConfig } from '../providers/config';
import { ask } from './ask';

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 3, text: 3, reasoning: undefined },
};
const stop = {
  type: 'finish' as const,
  finishReason: { unified: 'stop' as const, raw: undefined },
  usage,
};

function textStream(...deltas: string[]) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'text-start' as const, id: '1' },
        ...deltas.map((delta) => ({ type: 'text-delta' as const, id: '1', delta })),
        { type: 'text-end' as const, id: '1' },
        stop,
      ],
    }),
  };
}

function toolStream(toolName: string, input: object) {
  return {
    stream: simulateReadableStream({
      chunks: [
        {
          type: 'tool-call' as const,
          toolCallId: 'call-1',
          toolName,
          input: JSON.stringify(input),
        },
        {
          type: 'finish' as const,
          finishReason: { unified: 'tool-calls' as const, raw: undefined },
          usage,
        },
      ],
    }),
  };
}

const doStream = vi.fn<MockLanguageModelV4['doStream']>();
const runs: LlmRun[] = [];
const llm: LlmDeps = {
  resolveModel: async () => new MockLanguageModelV4({ doStream }),
  recordRun: async (run) => {
    runs.push(run);
  },
};
const groq: ModelConfig = { provider: 'groq', model: 'cloud-model' };
const ollama: ModelConfig = { provider: 'ollama', model: 'local-model' };

let store: ClientStore;

beforeEach(async () => {
  doStream.mockReset();
  runs.length = 0;
  ({ store } = await openTestStore({ start: '2026-10-30T10:00:00.000Z' }));
});

async function workout(text: string, title: string, privacy?: 'local_only') {
  const log = await store.write((tx) =>
    store.repos.rawLogs.capture(tx, {
      content: text,
      source: 'desktop_text',
      capturedTz: 'UTC',
      ...(privacy ? { privacy } : {}),
    }),
  );
  await store.write((tx) =>
    store.repos.activities.create(tx, {
      categoryId: seedCategoryId('workout'),
      title,
      loggedDate: '2026-10-29',
      rawLogId: log.id,
    }),
  );
  return log;
}

const question = (model: ModelConfig, onText = (_text: string) => {}) => ({
  question: 'what workouts did I do this week',
  model,
  timeZone: 'UTC',
  onText,
});

/** What the second model call could see: the tool's result, as sent to the provider. */
const sentToModel = () => JSON.stringify(doStream.mock.calls.at(-1)?.[0].prompt);

describe('ask', () => {
  it('answers from a tool result, streaming, with the sources it cited', async () => {
    const log = await workout('ran 5k', 'Run');
    doStream
      .mockResolvedValueOnce(toolStream('aggregate_metrics', { agg: 'count', category: 'workout' }))
      .mockResolvedValueOnce(textStream('You did 1 ', 'workout [1].'));
    const seen: string[] = [];

    const result = await ask(
      store,
      question(groq, (text) => seen.push(text)),
      llm,
    );

    expect(result.answer).toBe('You did 1 workout [1].');
    expect(seen.at(-1)).toBe('You did 1 workout [1].');
    expect(seen[0]).toBe('You did 1 ');
    expect(result.sources).toMatchObject([{ number: 1, rawLog: { id: log.id } }]);
    expect(sentToModel()).toContain('"result":1');
  });

  it('reports each pass of the model: its tokens and tools, never the text (v0.7.0 Day 1)', async () => {
    await workout('ran 5k', 'Run');
    doStream
      .mockResolvedValueOnce(toolStream('aggregate_metrics', { agg: 'count', category: 'workout' }))
      .mockResolvedValueOnce(textStream('You did 1 workout [1].'));
    const timing = vi.fn();

    await ask(store, { ...question(groq), onTiming: timing }, llm);

    expect(timing).toHaveBeenCalledOnce();
    const reported = timing.mock.calls[0]?.[0];
    expect(reported).toMatchObject({
      byCode: false,
      steps: [
        { inputTokens: 5, outputTokens: 3, tools: ['aggregate_metrics'] },
        { inputTokens: 5, outputTokens: 3, tools: [] },
      ],
    });
    expect(reported.firstTextMs).toBeGreaterThanOrEqual(0);
    expect(reported.totalMs).toBeGreaterThanOrEqual(reported.firstTextMs);
    expect(JSON.stringify(reported)).not.toMatch(/workout|ran 5k|You did/);
  });

  it('tells the model today’s date', async () => {
    doStream.mockResolvedValue(textStream('Nothing found.'));

    await ask(store, question(groq), llm);

    expect(JSON.stringify(doStream.mock.calls[0]?.[0].prompt)).toContain('friday 2026-10-30');
  });

  it('asks for the two labelled parts, cited, also on the last pass (v0.7.0 Day 4)', async () => {
    doStream
      .mockResolvedValueOnce(toolStream('query_tasks', { status: 'open' }))
      .mockResolvedValueOnce(textStream('You wrote:\nNothing about that.'));

    const result = await ask(store, question(ollama), llm);

    const first = JSON.stringify(doStream.mock.calls[0]?.[0].prompt);
    expect(first).toContain('You wrote:');
    expect(first).toContain('It looks like:');
    expect(first).toContain('Leave this part and its label out when you have none.');
    expect(first).toContain('even when there is only one entry');
    expect(first).toContain("don't show enough to answer, say so plainly");
    expect(sentToModel()).toContain('starting with \\"You wrote:\\"');
    // The labels go to the apps as they came: they find them with answerParts.
    expect(result.answer).toBe('You wrote:\nNothing about that.');
  });

  it('ignores a citation the model made up', async () => {
    doStream.mockResolvedValue(textStream('Probably 5 [42].'));

    const result = await ask(store, question(groq), llm);

    expect(result.sources).toEqual([]);
    expect(result.answer).toBe('Probably 5.');
  });

  it('saves the question locally and records the run', async () => {
    doStream.mockResolvedValue(textStream('Nothing found.'));

    await ask(store, question(groq), llm);

    expect(await store.db.select().from(askHistory)).toMatchObject([
      { question: 'what workouts did I do this week', answer: 'Nothing found.' },
    ]);
    expect(runs).toMatchObject([
      { purpose: 'analysis', provider: 'groq', ok: true, inputTokens: 5, outputTokens: 3 },
    ]);
  });

  it('keeps private entries from a cloud model', async () => {
    await workout('a secret', 'Therapy session', 'local_only');
    doStream
      .mockResolvedValueOnce(toolStream('query_activities', {}))
      .mockResolvedValueOnce(textStream('Nothing found.'));

    await ask(store, question(groq), llm);

    expect(sentToModel()).not.toContain('Therapy');
  });

  it('lets a local model read them', async () => {
    await workout('a secret', 'Therapy session', 'local_only');
    doStream
      .mockResolvedValueOnce(toolStream('query_activities', {}))
      .mockResolvedValueOnce(textStream('One session [1].'));

    const result = await ask(store, question(ollama), llm);

    expect(sentToModel()).toContain('Therapy');
    expect(result.sources).toHaveLength(1);
  });

  it('reports a provider failure with its code', async () => {
    doStream.mockRejectedValue(
      new APICallError({
        message: 'bad key',
        url: 'http://test.invalid',
        requestBodyValues: {},
        statusCode: 401,
      }),
    );

    await expect(ask(store, question(groq), llm)).rejects.toMatchObject({ code: 'llm_auth' });
    expect(runs).toMatchObject([{ ok: false, errorCode: 'llm_auth' }]);
    expect(await store.db.select().from(askHistory)).toEqual([]);
  });

  it('says a timeout took too long, even after a tool call', async () => {
    doStream.mockResolvedValueOnce(toolStream('query_tasks', {})).mockImplementationOnce(
      ({ abortSignal }) =>
        new Promise((_, reject) => {
          abortSignal?.addEventListener('abort', () => reject(abortSignal.reason));
        }),
    );

    await expect(ask(store, question({ ...ollama, timeoutMs: 20 }), llm)).rejects.toMatchObject({
      code: 'llm_unavailable',
      details: { reason: 'timeout' },
    });
    expect(runs).toMatchObject([{ ok: false, errorCode: 'llm_unavailable' }]);
  });

  it('turns thinking off and keeps the model loaded on Ollama only', async () => {
    doStream.mockImplementation(async () => textStream('None.'));

    await ask(store, question(ollama), llm);
    await ask(store, question(groq), llm);

    const sent = doStream.mock.calls.map(([options]) => options.providerOptions);
    expect(sent[0]).toEqual({ ollama: { reasoningEffort: 'none', keep_alive: '30m' } });
    expect(sent[1]).toBeUndefined();
  });

  it('makes the second pass answer, with no tools, after one more lookup (v0.7.0 Day 3)', async () => {
    doStream
      .mockResolvedValueOnce(toolStream('query_tasks', { status: 'open' }))
      .mockResolvedValueOnce(textStream('I found nothing about that.'));

    const result = await ask(store, question(ollama), llm);

    expect(result.answer).toBe('I found nothing about that.');
    expect(doStream).toHaveBeenCalledTimes(2);
    const last = doStream.mock.calls.at(-1)?.[0];
    expect(last?.tools ?? []).toEqual([]);
    expect(sentToModel()).toContain("You can't call any more tools.");
    expect(doStream.mock.calls[0]?.[0].tools?.length).toBeGreaterThan(0);
  });

  it('gives the model the likely entries before its first pass (v0.7.0 Day 3)', async () => {
    const log = await workout('ran 5k by the river', 'Run');
    doStream.mockResolvedValueOnce(textStream('You ran 5k [1].'));
    const timing = vi.fn();

    const result = await ask(store, { ...question(groq), onTiming: timing }, llm);

    const first = JSON.stringify(doStream.mock.calls[0]?.[0].prompt);
    expect(first).toContain('"toolName":"get_logs"');
    expect(first).toContain('ran 5k by the river');
    expect(result.sources).toMatchObject([{ number: 1, rawLog: { id: log.id } }]);
    expect(timing.mock.calls[0]?.[0]).toMatchObject({ gathered: 1, steps: [{ tools: [] }] });
  });

  it('lists the category slugs instead of offering list_categories, and caps the answer', async () => {
    doStream.mockResolvedValueOnce(textStream('None.'));

    await ask(store, question(ollama), llm);

    const sent = doStream.mock.calls[0]?.[0];
    expect(JSON.stringify(sent?.prompt)).toContain('The category slugs are: ');
    expect(JSON.stringify(sent?.prompt)).toContain('workout');
    expect(sent?.tools?.map((tool) => tool.name)).not.toContain('list_categories');
    expect(sent?.tools?.map((tool) => tool.name)).toContain('query_tasks');
    expect(sent?.maxOutputTokens).toBe(400);
  });

  it('gathers no private entries for a cloud model', async () => {
    await workout('a secret', 'Therapy session', 'local_only');
    doStream.mockResolvedValueOnce(textStream('Nothing found.'));

    await ask(store, question(groq), llm);

    expect(sentToModel()).not.toContain('a secret');
    expect(sentToModel()).toContain('found no entries');
  });

  it('gathers them for a model on this PC', async () => {
    await workout('a secret', 'Therapy session', 'local_only');
    doStream.mockResolvedValueOnce(textStream('One session [1].'));

    await ask(store, question(ollama), llm);

    expect(sentToModel()).toContain('a secret');
  });

  it('treats an empty answer as a refusal', async () => {
    doStream.mockResolvedValue(textStream(''));

    await expect(ask(store, question(groq), llm)).rejects.toMatchObject({ code: 'llm_refused' });
  });
});

describe('ask: totals worked out by the app (v0.5.0 test build)', () => {
  async function sleep(day: string, hours: number) {
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: `slept ${hours} h`,
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    await store.write((tx) =>
      store.repos.activities.create(tx, {
        categoryId: seedCategoryId('health'),
        title: 'Sleep',
        loggedDate: day,
        rawLogId: log.id,
        metrics: { sleep_h: hours },
      }),
    );
  }

  const system = () => JSON.stringify(doStream.mock.calls[0]?.[0].prompt);

  it('says nothing was recorded today, so an older entry is not taken for today', async () => {
    await sleep('2026-10-20', 2);

    const result = await ask(
      store,
      { ...question(groq), question: 'how much i have slept today' },
      llm,
    );

    expect(result.answer).toBe('Sleep, today (2026-10-30): nothing recorded.');
  });

  it('gives the model the exact total, as a lookup already made, when there is more to it', async () => {
    await sleep('2026-10-28', 2);
    await sleep('2026-10-29', 7.5);
    doStream.mockResolvedValueOnce(textStream('9.5 h, less than usual.'));

    await ask(
      store,
      { ...question(groq), question: 'did I sleep less than usual this month?' },
      llm,
    );

    expect(system()).toContain(
      'sleep, this month (2026-10-01 to 2026-10-30): total 9.5 h from 2 activities, average 4.8 h each. Sources: [1] [2].',
    );
    expect(system()).toContain('"toolName":"aggregate_metrics"');
    expect(system()).toContain('"result":9.5');
  });

  it('answers a plain totals question itself, without the model (test build 2026-11-25)', async () => {
    await sleep('2026-10-28', 2);
    await sleep('2026-10-29', 7.5);
    const seen: string[] = [];

    const result = await ask(
      store,
      {
        ...question(groq, (text) => seen.push(text)),
        question: 'How much I slept this month?',
      },
      llm,
    );

    expect(doStream).not.toHaveBeenCalled();
    expect(result.answer).toBe(
      'Sleep, this month (2026-10-01 to 2026-10-30): 9.5 h in total, from 2 activities, 4.8 h on average. [1] [2]',
    );
    expect(result.sources).toHaveLength(2);
    expect(seen.at(-1)).toBe(result.answer);
    expect(runs).toEqual([]);
  });

  it('reports an answer made by code alone with no passes of the model', async () => {
    await sleep('2026-10-29', 7.5);
    const timing = vi.fn();

    await ask(
      store,
      { ...question(groq), question: 'How much I slept this month?', onTiming: timing },
      llm,
    );

    expect(timing.mock.calls[0]?.[0]).toMatchObject({ byCode: true, firstTextMs: null, steps: [] });
  });

  it('counts a category the question names, by code (v0.7.0 Day 3)', async () => {
    await workout('ran 5k', 'Run');
    await workout('gym, legs', 'Leg day');

    const result = await ask(
      store,
      { ...question(groq), question: 'How many workouts did I do this week?' },
      llm,
    );

    expect(doStream).not.toHaveBeenCalled();
    expect(result.answer).toBe(
      'Workout, this week (2026-10-26 to 2026-10-30): 2 activities. [1] [2]',
    );
    expect(result.sources).toHaveLength(2);
  });

  it('gives the model the count when the question asks more', async () => {
    await workout('ran 5k', 'Run');
    doStream.mockResolvedValueOnce(textStream('1 workout [1], fewer than usual.'));

    await ask(
      store,
      { ...question(groq), question: 'how many workouts this week, fewer than usual?' },
      llm,
    );

    expect(system()).toContain(
      'Activities in category workout, this week (2026-10-26 to 2026-10-30): 1 activity, counted by the app. Sources: [1].',
    );
    expect(system()).toContain('"agg":"count"');
  });

  it('says plainly when nothing was recorded, without the model', async () => {
    const result = await ask(
      store,
      { ...question(groq), question: 'how much did I spend today' },
      llm,
    );

    expect(doStream).not.toHaveBeenCalled();
    expect(result.answer).toBe('Spent, today (2026-10-30): nothing recorded.');
  });

  it('adds nothing when the question names no period', async () => {
    doStream.mockResolvedValueOnce(textStream('…'));

    await ask(store, { ...question(groq), question: 'when did I last sleep badly' }, llm);

    expect(system()).not.toContain('Computed by the app');
  });
});

describe('ask: screen time (v0.8.0 Day 8)', () => {
  const sentPrompt = () => JSON.stringify(doStream.mock.calls[0]?.[0].prompt);

  async function screen(app: string, appName: string, seconds: number, hour = 10) {
    const project = await store.write((tx) =>
      store.repos.projects.create(tx, { name: 'Engineering' }),
    );
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        {
          loggedDate: '2026-10-30',
          hour,
          app,
          appName,
          projectId: project.id,
          tagPaths: [],
          activeSec: seconds,
          switchCount: 1,
          maxStreakSec: seconds,
        },
      ]),
    );
    return project;
  }

  it('answers how much screen time by code, with no model', async () => {
    await screen('Figma.exe', 'Figma', 7200);

    const result = await ask(
      store,
      { ...question(groq), question: 'How much screen time did I have today?' },
      llm,
    );

    expect(doStream).not.toHaveBeenCalled();
    expect(result.answer).toBe(
      'Screen time, today (2026-10-30): 2 h on screen. By project: Engineering 2 h. Most used: Figma 2 h.',
    );
    expect(runs).toEqual([]);
  });

  it('answers how long in one app, or on one project, by code', async () => {
    await screen('Code.exe', 'Visual Studio Code', 5400);

    const app = await ask(
      store,
      { ...question(groq), question: 'How long was I in Visual Studio Code this week?' },
      llm,
    );
    const project = await ask(
      store,
      { ...question(groq), question: 'how long on Engineering today' },
      llm,
    );

    expect(doStream).not.toHaveBeenCalled();
    expect(app.answer).toBe(
      'Visual Studio Code, this week (2026-10-26 to 2026-10-30): 1 h 30 min on screen.',
    );
    expect(project.answer).toBe('Engineering, today (2026-10-30): 1 h 30 min on screen.');
  });

  it('gives a cloud model the period’s screen totals without app names', async () => {
    await screen('Figma.exe', 'Figma', 7200);
    doStream.mockResolvedValueOnce(textStream('A long design day.'));

    await ask(store, { ...question(groq), question: 'why was I so tired today?' }, llm);

    const prompt = sentPrompt();
    expect(prompt).toContain('"toolName":"screen_time"');
    expect(prompt).toContain('"totalMin":120');
    expect(prompt).not.toContain('Figma');
  });

  it('gives app names to a model on this PC', async () => {
    await screen('Figma.exe', 'Figma', 7200);
    doStream.mockResolvedValueOnce(textStream('A long design day.'));

    await ask(store, { ...question(ollama), question: 'why was I so tired today?' }, llm);

    expect(sentPrompt()).toContain('Figma');
  });

  it('leaves a screen question with more to it to the model', async () => {
    await screen('Figma.exe', 'Figma', 7200);
    doStream.mockResolvedValueOnce(textStream('More than usual.'));

    await ask(
      store,
      { ...question(groq), question: 'was my screen time today more than usual?' },
      llm,
    );

    expect(doStream).toHaveBeenCalled();
  });
});
