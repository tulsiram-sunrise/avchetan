/**
 * Times Ask on a whole history with a model on this PC, pass by pass, for the v0.7.0 baseline
 * (docs/roadmap.md#v070--faster-and-clearer-answers, Day 1; measured again after Day 3 gathers
 * entries up front). Dev only, and slow: on a processor alone each pass can take minutes.
 *
 *   pnpm --filter @avchetan/server bench:ask [--db <path>] [--model granite4.2:8b] [--only 3]
 *
 * It runs the hub's Ask (`ask` from core, as the server's own device does) on a copy of a seeded
 * demo database (`pnpm --filter @avchetan/desktop demo:seed`; by default the 50,000-entry one at
 * `%APPDATA%\app.avchetan.demo-50k`), against Ollama at `OLLAMA_BASE_URL` or its default. The
 * clock is set an hour after the demo's last entry, so "yesterday" and "last week" find entries.
 * It searches by words, not by meaning: the demo has no embeddings on a hub.
 *
 * It prints durations, token counts and tool names only. The questions are made up, and the
 * answers are never printed: compare answers with `--show` on your own screen only.
 */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { type AskTiming, ask, createModel, type LlmDeps, type ModelConfig } from '@avchetan/core';
import { openClientStore } from '@avchetan/db/sqlite';
import { createNodeSqliteExecutor } from '@avchetan/db/testing';

/** Made-up questions over the demo's made-up entries (seed-demo.ts), one of each kind. */
const QUESTIONS = [
  // A plain total: code answers without the model.
  'How much did I sleep last week?',
  // A total with more to it: code's total, then the model.
  'Did I sleep better last week than the week before?',
  // One day's entries.
  'What did I do yesterday?',
  // A person, and promises.
  'What did I promise Ravi?',
  // Open tasks.
  'Which chores are still open?',
  // A pattern over time.
  'Have I been reading more this month than last month?',
  // Something the entries may not show.
  'Why was I tired on Monday?',
];

const { values: args } = parseArgs({
  options: {
    db: { type: 'string' },
    model: { type: 'string', default: 'granite4.2:8b' },
    only: { type: 'string' },
    show: { type: 'boolean', default: false },
  },
});
const source = args.db ?? join(process.env.APPDATA ?? '', 'app.avchetan.demo-50k', 'avchetan.db');
const model: ModelConfig = {
  provider: 'ollama',
  model: args.model,
  ...(process.env.OLLAMA_BASE_URL ? { baseUrl: process.env.OLLAMA_BASE_URL } : {}),
};

const out = (line: string) => process.stdout.write(`${line}\n`);
const s = (ms: number | null) => (ms === null ? '-' : `${(ms / 1000).toFixed(1)} s`);

const llm: LlmDeps = {
  resolveModel: (config) =>
    createModel(config, { fetch: globalThis.fetch, secrets: { get: async () => null } }),
  recordRun: async () => {},
};

function describe(timing: AskTiming): string[] {
  const head =
    `  ${timing.byCode ? 'by code' : `${timing.steps.length} passes`}, first words ${s(timing.firstTextMs)},` +
    ` total ${s(timing.totalMs)} (totals by code ${s(timing.computedMs)}, ${timing.gathered} entries gathered in ${s(timing.gatheredMs)})`;
  return [
    head,
    ...timing.steps.map(
      (step, index) =>
        `    pass ${index + 1}: ${s(step.ms)}, ${step.inputTokens ?? '?'} tokens in, ` +
        `${step.outputTokens ?? '?'} out${step.tools.length ? `, then ${step.tools.join(', ')}` : ''}`,
    ),
  ];
}

async function main() {
  if (!existsSync(source)) {
    throw new Error(`No demo database at ${source}; seed one with demo:seed, or pass --db`);
  }
  const work = mkdtempSync(join(tmpdir(), 'avchetan-bench-ask-'));
  try {
    const copy = join(work, 'device.db');
    copyFileSync(source, copy);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(source + suffix)) copyFileSync(source + suffix, copy + suffix);
    }
    const { raw, executor } = createNodeSqliteExecutor(copy);
    const last = raw.prepare('SELECT max(captured_at) AS at FROM raw_logs').get() as {
      at: string | null;
    };
    if (!last.at) throw new Error('The demo database has no entries');
    const now = Date.parse(last.at) + 60 * 60 * 1000;
    const store = await openClientStore({ executor, wallClock: () => now });
    out(`model ollama ${model.model}; demo ${source}; today is ${new Date(now).toISOString()}`);

    const picked = args.only ? [QUESTIONS[Number(args.only) - 1] ?? ''] : QUESTIONS;
    const all: AskTiming[] = [];
    for (const [index, question] of picked.entries()) {
      out(`${args.only ?? index + 1}. ${question}`);
      let timing: AskTiming | null = null;
      try {
        const result = await ask(
          store,
          {
            question,
            model,
            timeZone: 'Asia/Kolkata',
            onText: () => {},
            onTiming: (reported) => {
              timing = reported;
            },
          },
          llm,
        );
        if (args.show) out(`  answer: ${result.answer}`);
      } catch (error) {
        out(`  failed: ${(error as { code?: string }).code ?? (error as Error).name}`);
      }
      if (timing) {
        all.push(timing);
        for (const line of describe(timing)) out(line);
      }
    }

    const byModel = all.filter((timing) => !timing.byCode);
    if (byModel.length) {
      const total = byModel.reduce((sum, timing) => sum + timing.totalMs, 0);
      const passes = byModel.reduce((sum, timing) => sum + timing.steps.length, 0);
      const slowest = Math.max(...byModel.map((timing) => timing.totalMs));
      out(
        `\n${byModel.length} answered by the model: ${(passes / byModel.length).toFixed(1)} passes` +
          ` and ${s(total / byModel.length)} on average, slowest ${s(slowest)}`,
      );
    }
    raw.close();
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
