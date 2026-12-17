import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { buildCaptureInput } from '../capture';
import { MODEL_PRESETS } from '../models/presets';
import type { LlmProvider, ModelConfig } from '../providers/config';
import { apiKeySecretName, createModel } from '../providers/registry';
import { makeDailyBrief } from './daily-brief';
import { findWeeklyReview, makeWeeklyReview, reviewFindings, reviewReading } from './weekly-review';

/**
 * Makes a daily brief and a weekly review from made-up entries with a real model, to judge by
 * eye that the facts and the model's reading stay apart (v0.7.0 Day 5).
 * Manual only: `LLM_CHECK_OLLAMA=1 pnpm exec vitest run --config vitest.live.config.ts
 * src/analysis/brief.live.ts`.
 */
const SUNDAY = '2026-11-08';
const provider: LlmProvider = process.env.LLM_CHECK_OLLAMA ? 'ollama' : 'groq';
const apiKey = process.env.GROQ_API_KEY;

async function entry(
  store: ClientStore,
  date: string,
  text: string,
  category: 'workout' | 'health' | 'work',
  metrics: Record<string, number>,
) {
  const log = await store.write((tx) =>
    store.repos.rawLogs.capture(
      tx,
      // Written on its own day, so the brief sees only that day's entries.
      {
        ...buildCaptureInput(text, { source: 'desktop_text', capturedTz: 'UTC' }),
        capturedAt: `${date}T18:00:00.000Z`,
      },
    ),
  );
  await store.write((tx) =>
    store.repos.activities.create(tx, {
      rawLogId: log.id,
      categoryId: seedCategoryId(category),
      title: text.slice(0, 40),
      loggedDate: date,
      metrics,
    }),
  );
}

describe('live brief and review', () => {
  it.runIf(provider === 'ollama' || apiKey)(
    'keeps what was written apart from the reading',
    async () => {
      const { store } = await openTestStore({ start: `${SUNDAY}T20:00:00.000Z` });
      // Four weeks: short sleep with low energy on 4 days, 3 of them this week.
      for (let index = 0; index < 28; index++) {
        const date = addDays(SUNDAY, index - 27);
        const short = [5, 21, 23, 25].includes(index);
        await entry(
          store,
          date,
          short ? 'slept badly, low energy all day' : 'slept fine, good energy',
          'health',
          short ? { sleep_h: 5.5, energy: 2 } : { sleep_h: 7, energy: 4 },
        );
      }
      await entry(store, SUNDAY, 'ran 5k by the river, shoulder hurt after', 'workout', {
        distance_km: 5,
        duration_min: 32,
      });
      await entry(store, SUNDAY, 'worked on the report for 2 hours', 'work', {
        duration_min: 120,
      });
      await store.write((tx) =>
        store.repos.tasks.create(tx, { title: 'Send the invoice', dueDate: SUNDAY }),
      );

      const secrets = new MemorySecretStore();
      if (apiKey) await secrets.set(apiKeySecretName('groq'), apiKey);
      const model =
        process.env[`LLM_CHECK_${provider.toUpperCase()}_MODEL`] ??
        MODEL_PRESETS.find((preset) => preset.provider === provider)?.analysisModel;
      const config: ModelConfig = { provider, model: model as string, timeoutMs: 170_000 };
      const llm = {
        resolveModel: (slot: ModelConfig) => createModel(slot, { fetch, secrets }),
        recordRun: async () => {},
      };

      const brief = await makeDailyBrief(
        store,
        { day: SUNDAY, timeZone: 'UTC', models: [config] },
        llm,
      );
      expect(brief.status).toBe('made');
      if (brief.status === 'made') process.stdout.write(`\nBRIEF\n${brief.brief.notes}\n`);

      // Sunday's brief made the review too; make it once more to see a second wording.
      await makeWeeklyReview(store, { sunday: SUNDAY, timeZone: 'UTC', models: [config] }, llm);
      const review = await findWeeklyReview(store, SUNDAY);
      process.stdout.write(
        `\nREVIEW findings:\n- ${reviewFindings(review).join('\n- ')}\nreading: ${reviewReading(review)}\n`,
      );
    },
    580_000,
  );
});
