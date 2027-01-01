import { MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { MODEL_PRESETS } from '../src/models/presets';
import { groundReply } from '../src/planner/ground';
import { interpretPlan } from '../src/planner/interpret';
import { planRequest } from '../src/planner/request';
import { modelConfigSchema } from '../src/providers/config';
import { apiKeySecretName, createModel } from '../src/providers/registry';

/**
 * Plans read by a real model. Manual only, never in CI: `pnpm test:live test/plan.live.ts` in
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

/** A Wednesday. */
const TODAY = '2026-10-28';
const hours = (from: number, to: number) => ({ from: from * 60, to: to * 60 });
const title = (word: RegExp) => expect.stringMatching(word);

const CASES: { words: string; kind?: string; expected: object }[] = [
  {
    words: "Plan tomorrow, I'm free 10 to 6: report 2h, gym, call the bank",
    expected: {
      dates: ['2026-10-29'],
      freeHours: [hours(10, 18)],
      items: [
        { title: title(/report/i), minutes: 120 },
        { title: title(/gym/i), minutes: 0 },
        { title: title(/bank/i), minutes: 0 },
      ],
    },
  },
  {
    words: 'write slides for 90 minutes, dentist at 3pm, read a book in the evening',
    expected: {
      dates: [],
      freeHours: [],
      items: [
        { title: title(/slides/i), minutes: 90, at: '' },
        { title: title(/dentist/i), minutes: 0, at: '15:00' },
        { title: title(/read/i), minutes: 0, part: 'evening' },
      ],
    },
  },
  {
    words:
      'free from 9 to 1 and 3 to 5 on friday. paint the fence, lunch with Asha, tidy the shed 45 min',
    expected: {
      dates: ['2026-10-30'],
      freeHours: [hours(9, 13), hours(15, 17)],
      items: [{ kind: 'work' }, { kind: 'break' }, { minutes: 45 }],
    },
  },
  {
    words: 'thursday: clean the kitchen 1 hour. friday: visit Mum, buy a gift',
    expected: {
      dates: ['2026-10-29', '2026-10-30'],
      items: [
        { title: title(/kitchen/i), minutes: 60, date: '2026-10-29' },
        { title: title(/mum/i), date: '2026-10-30' },
        { title: title(/gift/i) },
      ],
    },
  },
  {
    words: 'help me make a daily routine: I work 9 to 6, want to exercise, read, and sleep by 11',
    kind: 'schedule',
    expected: {
      kind: 'schedule',
      items: [
        { title: title(/work/i), at: '09:00', until: '18:00', hours: 'work' },
        { title: title(/exercise/i), at: '', hours: 'none' },
        { title: title(/read/i), at: '', hours: 'none' },
        { title: title(/sleep/i), at: '23:00', hours: 'sleep' },
      ],
    },
  },
  {
    words:
      'I want a weekly routine. Swimming on tuesday and friday 7 to 8 am, lunch at 1, clean the house 1 hour on saturday, sleep 11 to 6:30',
    kind: 'schedule',
    expected: {
      kind: 'schedule',
      items: [
        { title: title(/swim/i), at: '07:00', until: '08:00', weekdays: ['tuesday', 'friday'] },
        { title: title(/lunch/i), at: '13:00', weekdays: [], kind: 'break' },
        { title: title(/clean/i), minutes: 60, weekdays: ['saturday'] },
        { title: title(/sleep/i), until: '06:30', hours: 'sleep' },
      ],
    },
  },
  {
    words: 'tomorrow: meeting 3 to 4, then gym',
    expected: {
      kind: 'day_plan',
      dates: ['2026-10-29'],
      items: [{ title: title(/meeting/i), at: '15:00', until: '16:00' }, { title: title(/gym/i) }],
    },
  },
  {
    words: 'today: 25 minutes of piano, pick up the parcel at 17:30, 2 hours on the tax forms',
    expected: {
      dates: [TODAY],
      items: [
        { title: title(/piano/i), minutes: 25, at: '' },
        { title: title(/parcel/i), minutes: 0, at: '17:30' },
        { title: title(/tax/i), minutes: 120, at: '' },
      ],
    },
  },
  {
    words: 'kal report likhna hai 2 ghante, phir jam ke bazaar',
    expected: { items: [{ title: title(/report/i) }, { title: title(/bazaar/i) }] },
  },
  // The examples of docs/user-guide/day-planner.md: what people copy has to work.
  {
    words: 'free 10 to 6: report 2h, gym, call the bank',
    expected: { dates: [], freeHours: [hours(10, 18)], items: [{ minutes: 120 }, {}, {}] },
  },
  {
    words: 'tomorrow: dentist at 11, groceries in the evening',
    expected: {
      dates: ['2026-10-29'],
      items: [{ at: '11:00' }, { title: title(/groceries/i), at: '', part: 'evening' }],
    },
  },
  {
    words: "I'm free 7 to 9 pm: read 30 min, practise guitar",
    expected: {
      freeHours: [hours(19, 21)],
      items: [
        { minutes: 30, at: '' },
        { title: title(/guitar/i), at: '' },
      ],
    },
  },
  {
    words: 'saturday: clean the garage 3h. sunday: call Mum, iron shirts',
    expected: {
      dates: ['2026-10-31', '2026-11-01'],
      items: [
        { title: title(/garage/i), minutes: 180, date: '2026-10-31' },
        { title: title(/mum/i), date: '2026-11-01' },
        { title: title(/shirts/i), date: '2026-11-01' },
      ],
    },
  },
  {
    words: 'free 9 to 12 and 2 to 5: slides 90 min, emails 20 min',
    expected: {
      freeHours: [hours(9, 12), hours(14, 17)],
      items: [{ minutes: 90 }, { minutes: 20 }],
    },
  },
  {
    words: 'a daily routine: work 9 to 6, lunch at 1, exercise, read, sleep by 11',
    kind: 'schedule',
    expected: {
      kind: 'schedule',
      items: [
        { at: '09:00', until: '18:00', hours: 'work' },
        { at: '13:00' },
        { title: title(/exercise/i), at: '' },
        { title: title(/read/i), at: '' },
        { at: '23:00', hours: 'sleep' },
      ],
    },
  },
  { words: 'I like the new curtains', kind: 'none', expected: { items: [] } },
];

describe.runIf(provider === 'ollama' || key)('planning with a real model', () => {
  it.each(CASES)('$words', { timeout: 240_000 }, async ({ words, kind, expected }) => {
    if (key) await secrets.set(apiKeySecretName(provider), key);
    const reply = await interpretPlan({ words, today: TODAY }, [config], {
      resolveModel: (model) => createModel(model, { fetch, secrets }),
      recordRun: async () => {},
    });
    expect(reply.kind).toBe(kind ?? 'day_plan');
    expect(
      planRequest(groundReply(reply, words, TODAY), TODAY),
      JSON.stringify(reply),
    ).toMatchObject(expected);
  });
});
