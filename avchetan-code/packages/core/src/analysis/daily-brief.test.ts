import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { TimerScheduler } from '@avchetan/shared';
import { MockLanguageModelV4 } from 'ai/test';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCaptureInput } from '../capture';
import type { LlmDeps } from '../llm/generate-structured';
import { SYSTEM } from '../prompts/daily-brief.v5';
import type { ModelConfig } from '../providers/config';
import { type BriefText, briefNotes, parseBriefNotes } from './brief-notes';
import {
  createBriefRunner,
  dueBriefDays,
  loadBriefFailure,
  saveBriefFailure,
  saveBriefSettings,
} from './brief-schedule';
import { dailyBriefId, entriesSinceBrief, findDailyBrief, makeDailyBrief } from './daily-brief';
import { isFrictionTag } from './review-rules';

const DAY = '2026-10-26';
const TZ = 'UTC';
const groq: ModelConfig = { provider: 'groq', model: 'test-model' };
const ollama: ModelConfig = { provider: 'ollama', model: 'local-model' };

const text: BriefText = {
  wentWell: 'You ran 5 km and worked 2 h on the schema.',
  needsAttention: 'Your shoulder hurt after the run.',
  observation: 'Try a lighter warm-up tomorrow.',
};

function fakeLlm(answer: BriefText = text) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: 'text', text: JSON.stringify(answer) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  const llm: LlmDeps = { resolveModel: async () => model, recordRun: async () => {} };
  return { llm, prompts };
}

let store: ClientStore;
let raw: Awaited<ReturnType<typeof openTestStore>>['raw'];
let advance: (ms: number) => void;

beforeEach(async () => {
  ({ store, raw, advance } = await openTestStore({ start: `${DAY}T10:00:00.000Z` }));
});

const capture = (content: string) =>
  store.write((tx) =>
    store.repos.rawLogs.capture(
      tx,
      buildCaptureInput(content, { source: 'desktop_text', capturedTz: TZ }),
    ),
  );

/** As if every entry so far had been organized. */
const organizeAll = () => raw.prepare("UPDATE raw_logs SET status = 'processed'").run();

async function workout(rawLogId: string, minutes: number) {
  await store.write((tx) =>
    store.repos.activities.create(tx, {
      rawLogId,
      categoryId: seedCategoryId('workout'),
      title: 'Morning run',
      loggedDate: DAY,
      metrics: { duration_min: minutes },
    }),
  );
}

describe('makeDailyBrief', () => {
  it('saves one system activity with the bullets, from facts counted in code', async () => {
    const log = await capture('ran 5 km, shoulder hurts #shoulder-pain');
    await workout(log.id, 30);
    await workout(log.id, 45);
    const { llm, prompts } = fakeLlm();

    const result = await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(result.status).toBe('made');
    const brief = await findDailyBrief(store, DAY);
    expect(brief).toMatchObject({
      id: dailyBriefId(DAY),
      origin: 'system',
      categoryId: seedCategoryId('reflection'),
      loggedDate: DAY,
      metrics: { kind: 'daily_brief' },
      notes: briefNotes(text),
    });
    expect(prompts[0]).toContain('Total time logged: 1 h 15 min');
    expect(prompts[0]).toContain('Friction tags: shoulder-pain');
  });

  it('makes nothing for a day without entries', async () => {
    const { llm, prompts } = fakeLlm();

    const result = await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(result).toEqual({ status: 'empty' });
    expect(prompts).toEqual([]);
    expect(await findDailyBrief(store, DAY)).toBeUndefined();
  });

  it('keeps private entries from a cloud model', async () => {
    await capture('a normal day at work');
    await capture('the secret appointment !private');
    const { llm, prompts } = fakeLlm();

    await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(prompts[0]).toContain('a normal day at work');
    expect(prompts[0]).not.toContain('secret appointment');
  });

  it('lets a model on this device read private entries', async () => {
    await capture('the secret appointment !private');
    const { llm, prompts } = fakeLlm();

    await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [ollama] }, llm);

    expect(prompts[0]).toContain('secret appointment');
  });

  it('treats a day with only private entries as empty for a cloud model', async () => {
    await capture('the secret appointment !private');
    const { llm, prompts } = fakeLlm();

    const result = await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(result.status).toBe('empty');
    expect(prompts).toEqual([]);
  });

  it('converges with the same brief made on another device', async () => {
    const other = (await openTestStore({ start: `${DAY}T10:00:00.000Z` })).store;
    for (const device of [store, other]) {
      await device.write((tx) =>
        device.repos.rawLogs.capture(
          tx,
          buildCaptureInput('a day', { source: 'desktop_text', capturedTz: TZ }),
        ),
      );
      await makeDailyBrief(device, { day: DAY, timeZone: TZ, models: [groq] }, fakeLlm().llm);
    }
    const fromOther = await findDailyBrief(other, DAY);
    if (!fromOther) throw new Error('no brief on the other device');

    const own = await findDailyBrief(store, DAY);
    // Same ID on both devices: LWW keeps one row instead of two briefs.
    expect(fromOther.id).toBe(own?.id);

    await store.sync.applyRemote([{ table: 'activities', row: fromOther }]);
    const rows = raw.prepare("SELECT count(*) AS n FROM activities WHERE origin = 'system'").get();
    expect(rows).toEqual({ n: 1 });
  });
});

describe('the brief’s screen time (v0.8.0 Day 8)', () => {
  async function screenDay() {
    const project = await store.write((tx) =>
      store.repos.projects.create(tx, { name: 'Engineering' }),
    );
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        {
          loggedDate: DAY,
          hour: 9,
          app: 'Figma.exe',
          appName: 'Figma',
          projectId: project.id,
          tagPaths: [],
          activeSec: 7200,
          switchCount: 1,
          maxStreakSec: 3600,
        },
      ]),
    );
  }

  it('saves an On screen line that names no app, and tells a cloud model no app either', async () => {
    await screenDay();
    await capture('Long design review');
    organizeAll();
    const { llm, prompts } = fakeLlm();

    const result = await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    if (result.status !== 'made') throw new Error('no brief');
    expect(parseBriefNotes(result.brief.notes)).toMatchObject({
      onScreen: '2 h on screen; Engineering 2 h',
    });
    expect(prompts[0]).toContain('On screen (counted by the app): 2 h on screen; Engineering 2 h');
    expect(prompts[0]).not.toContain('Figma');
  });

  it('tells a model on this PC the apps, but still saves none', async () => {
    await screenDay();
    await capture('Long design review');
    organizeAll();
    const { llm, prompts } = fakeLlm();

    const result = await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [ollama] }, llm);

    expect(prompts[0]).toContain('apps: Figma 2 h');
    expect(result.status === 'made' && result.brief.notes).not.toContain('Figma');
  });
});

describe('what needs attention (§10)', () => {
  const daily = { freq: 'daily', start: DAY } as const;

  it('lists tasks not done or partly done, chores not ticked and routines not kept', async () => {
    await capture('a long day');
    const today = DAY;
    await store.write(async (tx) => {
      const { tasks, routines } = store.repos;
      await tasks.create(tx, { title: 'Call the bank', dueDate: DAY });
      const report = await tasks.create(tx, { title: 'Write the report', dueDate: DAY });
      await tasks.partlyDone(tx, report.id, 40);
      const party = await tasks.create(tx, { title: 'Plan the party', dueDate: DAY });
      await tasks.cancel(tx, party.id, today);
      const bills = await tasks.create(tx, { title: 'Pay the bills', dueDate: DAY });
      await tasks.complete(tx, bills.id, today);

      await routines.create(tx, {
        title: 'Water plants',
        kind: 'confirm',
        repeatRule: daily,
      });
      const walk = await routines.create(tx, { title: 'Walk', kind: 'confirm', repeatRule: daily });
      const read = await routines.create(tx, { title: 'Read', kind: 'confirm', repeatRule: daily });
      const sleep = await routines.create(tx, {
        title: 'Sleep',
        kind: 'assumed',
        repeatRule: daily,
      });
      await routines.create(tx, { title: 'Work hours', kind: 'assumed', repeatRule: daily });
      await routines.ensureDays(tx, today);
      await routines.setDayStatus(tx, walk.id, DAY, 'done');
      await routines.setDayStatus(tx, read.id, DAY, 'skipped');
      await routines.setDayStatus(tx, sleep.id, DAY, 'skipped');
    });
    const { llm, prompts } = fakeLlm();

    await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(prompts[0]).toContain('Tasks done: Pay the bills');
    expect(prompts[0]).toContain('Chores done: Walk');
    expect(prompts[0]).toContain('- Tasks due and not done: Call the bank');
    expect(prompts[0]).toContain('- Tasks only partly done: Write the report (40%)');
    // A skipped chore was a choice, like a cancelled task: neither is missed.
    expect(prompts[0]).toContain('- Chores not done: Water plants');
    expect(prompts[0]).toContain("- Routines that didn't happen: Sleep");
    expect(prompts[0]).not.toContain('Plan the party');
  });

  it('says none when nothing was missed', async () => {
    await capture('a calm day');
    const { llm, prompts } = fakeLlm();

    await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(prompts[0]).toContain('- Tasks due and not done: none');
    expect(prompts[0]).toContain('- Chores not done: none');
  });

  it('keeps a task from a private entry away from a cloud model', async () => {
    await capture('a normal day');
    const secret = await capture('see the secret doctor !private');
    await store.write((tx) =>
      store.repos.tasks.create(tx, {
        title: 'Book the secret doctor',
        dueDate: DAY,
        rawLogId: secret.id,
      }),
    );
    const { llm, prompts } = fakeLlm();

    await makeDailyBrief(store, { day: DAY, timeZone: TZ, models: [groq] }, llm);

    expect(prompts[0]).not.toContain('secret doctor');
  });
});

describe('brief notes', () => {
  it('read back with and without a Needs attention line', () => {
    expect(parseBriefNotes(briefNotes(text))).toEqual({ ...text, onScreen: null });
    const calm = { ...text, needsAttention: null };
    expect(parseBriefNotes(briefNotes(calm))).toEqual({ ...calm, onScreen: null });
  });

  it('are labelled, so a brief without a reading reads right (v0.7.0 Day 5)', () => {
    const noReading = { ...text, observation: null };
    expect(briefNotes(noReading)).toBe(
      'Went well: You ran 5 km and worked 2 h on the schema.\nNeeds attention: Your shoulder hurt after the run.',
    );
    expect(parseBriefNotes(briefNotes(noReading))).toEqual({ ...noReading, onScreen: null });
    expect(parseBriefNotes(briefNotes({ ...noReading, needsAttention: null }))).toEqual({
      ...noReading,
      needsAttention: null,
      onScreen: null,
    });
    expect(briefNotes(text).split('\n').at(-1)).toBe(
      'It looks like: Try a lighter warm-up tomorrow.',
    );
  });

  it('leave out a part the model filled with "null" or "None."', () => {
    const notes = briefNotes({ ...text, needsAttention: 'None.', observation: 'null' });
    expect(notes).toBe('Went well: You ran 5 km and worked 2 h on the schema.');
    expect(parseBriefNotes(notes)).toEqual({
      ...text,
      needsAttention: null,
      observation: null,
      onScreen: null,
    });
  });

  it('read a brief saved before v0.7.0, without labels', () => {
    expect(parseBriefNotes('Ran 5 km.\nTry stretching.')).toEqual({
      wentWell: 'Ran 5 km.',
      needsAttention: null,
      observation: 'Try stretching.',
      onScreen: null,
    });
    expect(parseBriefNotes('Ran 5 km.\nShoulder hurt.\nTry stretching.')).toEqual({
      wentWell: 'Ran 5 km.',
      needsAttention: 'Shoulder hurt.',
      observation: 'Try stretching.',
      onScreen: null,
    });
  });

  it('keep the app’s own On screen line apart from the model’s parts (v0.8.0 Day 8)', () => {
    const notes = briefNotes(text, '2 h on screen; Engineering 2 h');
    expect(notes.split('\n').at(-1)).toBe('On screen: 2 h on screen; Engineering 2 h');
    expect(parseBriefNotes(notes)).toEqual({ ...text, onScreen: '2 h on screen; Engineering 2 h' });
  });

  it('let the model leave its reading out', () => {
    expect(SYSTEM).toContain('Use null only when nothing in the day suggests one.');
  });

  it('show an edited brief as plain lines', () => {
    expect(parseBriefNotes('one\ntwo\nthree\nfour')).toEqual({
      lines: ['one', 'two', 'three', 'four'],
    });
  });
});

describe('isFrictionTag', () => {
  it('spots pain, tiredness and blockers', () => {
    expect(isFrictionTag('shoulder-pain')).toBe(true);
    expect(isFrictionTag('health/sleep')).toBe(true);
    expect(isFrictionTag('work/blocked')).toBe(true);
    expect(isFrictionTag('low-energy')).toBe(true);
    expect(isFrictionTag('running')).toBe(false);
    expect(isFrictionTag('painting')).toBe(false);
  });
});

describe('dueBriefDays', () => {
  it('has yesterday, and today once the brief time has passed', () => {
    const at = (now: string) => dueBriefDays({ now, timeZone: 'Asia/Kolkata', time: '21:00' });
    expect(at('2026-11-05T15:29:00.000Z')).toEqual(['2026-11-04']); // 20:59
    expect(at('2026-11-05T15:30:00.000Z')).toEqual(['2026-11-04', '2026-11-05']); // 21:00
  });

  it('waits the grace period, also across midnight', () => {
    const due = (now: string) =>
      dueBriefDays({ now, timeZone: 'UTC', time: '23:45', graceMinutes: 30 });
    expect(due('2026-11-05T23:50:00.000Z')).toEqual(['2026-11-04']);
    expect(due('2026-11-06T00:20:00.000Z')).toEqual(['2026-11-04', '2026-11-05']);
  });
});

describe('createBriefRunner', () => {
  function runner(made: string[], canMake = true) {
    return createBriefRunner({
      store,
      scheduler: new TimerScheduler(),
      timeZone: () => TZ,
      canMake: async () => canMake,
      make: async (day) => {
        made.push(day);
        await store.write((tx) =>
          store.repos.activities.saveSystem(tx, {
            id: dailyBriefId(day),
            categoryId: seedCategoryId('reflection'),
            title: 'Daily brief',
            loggedDate: day,
          }),
        );
        return 'made';
      },
    });
  }

  it('makes a due brief once', async () => {
    await saveBriefSettings(store, { time: '09:00' });
    await capture('a day');
    organizeAll();
    const made: string[] = [];
    const brief = runner(made);

    await brief.wake();
    await brief.wake();

    expect(made).toEqual([DAY]);
  });

  it('leaves a deleted brief deleted', async () => {
    await saveBriefSettings(store, { time: '09:00' });
    await capture('a day');
    organizeAll();
    const made: string[] = [];
    await runner(made).wake();
    await store.write((tx) => store.repos.activities.softDelete(tx, dailyBriefId(DAY)));

    await runner(made).wake();

    expect(made).toEqual([DAY]);
  });

  it('does nothing before the brief time, when turned off, or without a model', async () => {
    await capture('a day');
    organizeAll();
    const made: string[] = [];
    await saveBriefSettings(store, { time: '22:00' });
    await runner(made).wake();
    await saveBriefSettings(store, { time: '09:00', enabled: false });
    await runner(made).wake();
    await saveBriefSettings(store, { enabled: true });
    await runner(made, false).wake();

    expect(made).toEqual([]);
  });

  it("waits for the day's entries to be organized, for at most an hour", async () => {
    await saveBriefSettings(store, { time: '09:00' });
    await capture('first');
    organizeAll();
    await capture('second, still waiting');
    const made: string[] = [];

    await runner(made).wake();
    expect(made).toEqual([]);

    advance(59 * 60_000);
    await runner(made).wake();
    expect(made).toEqual([]);

    advance(2 * 60_000);
    await runner(made).wake();
    expect(made).toEqual([DAY]);
  });

  it('makes it as soon as nothing is waiting', async () => {
    await saveBriefSettings(store, { time: '09:00' });
    await capture('first');
    await capture('second');
    const made: string[] = [];
    await runner(made).wake();
    expect(made).toEqual([]);

    organizeAll();
    await runner(made).wake();

    expect(made).toEqual([DAY]);
  });

  it("doesn't make a past day's brief for an entry written about it later", async () => {
    await saveBriefSettings(store, { time: '09:00' });
    const { id } = await capture('yesterday I swam 20 laps');
    await store.write((tx) =>
      store.repos.activities.create(tx, {
        rawLogId: id,
        categoryId: seedCategoryId('workout'),
        title: 'Swim',
        loggedDate: '2026-10-25',
      }),
    );
    organizeAll();
    const made: string[] = [];

    await runner(made).wake();

    // Only today's brief: the entry was written on the 26th.
    expect(made).toEqual([DAY]);
  });

  it('still makes a missed brief for yesterday the next morning', async () => {
    await saveBriefSettings(store, { time: '21:00' });
    await capture('a day');
    organizeAll();
    advance(14 * 60 * 60_000); // 00:00 the next day, before its brief time
    const made: string[] = [];

    await runner(made).wake();

    expect(made).toEqual([DAY]);
  });
});

describe('entriesSinceBrief', () => {
  it('counts entries written or organized after the brief was made', () => {
    const brief = { updatedAt: '2026-11-08T18:20:00.000Z' };
    const entries = [
      { capturedAt: '2026-11-08T18:00:00.000Z', processedAt: '2026-11-08T18:10:00.000Z' },
      { capturedAt: '2026-11-08T18:00:00.000Z', processedAt: '2026-11-08T18:30:00.000Z' },
      { capturedAt: '2026-11-08T18:25:00.000Z', processedAt: null },
      { capturedAt: '2026-11-08T18:05:00.000Z', processedAt: null },
    ];

    expect(entriesSinceBrief(entries, brief)).toBe(2);
  });
});

describe('brief failure', () => {
  it('is saved, and cleared again after a brief succeeds', async () => {
    await saveBriefFailure(store, { day: DAY, code: 'llm_auth', message: 'Bad key' });
    expect(await loadBriefFailure(store)).toEqual({
      day: DAY,
      code: 'llm_auth',
      message: 'Bad key',
    });

    await saveBriefFailure(store, null);

    expect(await loadBriefFailure(store)).toBeNull();
  });
});
