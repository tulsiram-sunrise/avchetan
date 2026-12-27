import type { ClientStore, RawLog } from '@avchetan/db/sqlite';
import { addDays, createLogger, LlmError, localDate, weekdayOf } from '@avchetan/shared';
import { type LanguageModelUsage, type ModelMessage, stepCountIs, streamText } from 'ai';
import type { LlmDeps } from '../llm/generate-structured';
import { buildSystem, FINAL_STEP_NOTE } from '../prompts/analysis.v2';
import type { ModelConfig } from '../providers/config';
import { modelTimeoutError, toLlmError } from '../providers/errors';
import { PROVIDER_ADAPTERS } from '../providers/registry';
import { hasScreenTime, screenToolOutput, screenTotals } from '../screen-time/facts';
import {
  isPlainScreenQuestion,
  knownScreenApps,
  screenAnswer,
  screenQuestionOf,
} from '../screen-time/questions';
import { type Gathered, gatherEntries, gatherLookups, type Lookup } from './gather';
import {
  type CategoryName,
  factLine,
  isPlainTotalsQuestion,
  PERIOD_WORDS,
  periodOf,
  plainAnswer,
  type QuestionPeriod,
  type Totals,
  topicOf,
} from './question-facts';
import {
  createAnalysisTools,
  createCitations,
  normalizeCitations,
  type SearchHistory,
} from './tools';

const log = createLogger('ask');

/**
 * Code gathers the likely entries first (gather.ts), so the model answers in the first pass or
 * looks once more and answers in the second (v0.7.0 Day 3; it was 6, and Day 1 measured 3.8
 * passes and 86 s on average on the hub).
 */
const MAX_STEPS = 2;
/**
 * A pass writes at most this much. Answers are a few sentences (18–310 tokens measured on Day 3),
 * but a small model once ran on to 1,723 tokens and 277 s, and wrote out its reasoning until the
 * timeout; on a processor 400 tokens take about 80 s.
 */
const MAX_ANSWER_TOKENS = 400;

/** The tools without list_categories, for when the prompt already lists the slugs. */
function withoutCategoryList<Tools extends { list_categories: unknown }>(
  tools: Tools,
): Omit<Tools, 'list_categories'> {
  const { list_categories: _listed, ...rest } = tools;
  return rest;
}
const CLOUD_TIMEOUT_MS = 90_000;
/**
 * Ask may look things up a few times before answering, and on a processor alone each step takes
 * minutes: 3 minutes timed out on a real PC (v0.5.0 test build 3; 6 chosen 2026-11-25).
 */
export const ASK_LOCAL_TIMEOUT_MS = 360_000;
const LOCAL_TIMEOUT_MS = ASK_LOCAL_TIMEOUT_MS;

export type AskSource = { number: number; rawLog: RawLog };
export type AskResult = { answer: string; sources: AskSource[] };

export type AskRequest = {
  question: string;
  model: ModelConfig;
  timeZone: string;
  /** Receives the answer as it arrives. */
  onText: (text: string) => void;
  abortSignal?: AbortSignal;
  /** Search by meaning on the hub; without it Ask searches by words only. */
  searchHistory?: SearchHistory;
  /** Receives how long each part took, once the answer is done (for the Ask benchmark). */
  onTiming?: (timing: AskTiming) => void;
};

/** One pass of the model: its duration, prompt and answer size, and the tools it asked for. */
export type AskStep = {
  ms: number;
  inputTokens: number | null;
  outputTokens: number | null;
  tools: string[];
};

/**
 * Where an answer's time went (v0.7.0 Day 1): durations, token counts and tool names only, never
 * the question, the entries or the answer.
 */
export type AskTiming = {
  /** Working out the question's totals before the model starts. */
  computedMs: number;
  /** Gathering the likely entries after that, and how many (both 0 when code answered alone). */
  gatheredMs: number;
  gathered: number;
  /** From the start until the first words of the answer, or null when none came. */
  firstTextMs: number | null;
  totalMs: number;
  /** True when code answered alone (a plain totals question). */
  byCode: boolean;
  steps: AskStep[];
};

/**
 * The question's period and number, added up by code with the same totals tool the model has,
 * so its sources are cited the same way. Null when the question names no period or number this
 * understands, or a category this log doesn't have.
 */
async function computedFacts(
  question: string,
  period: QuestionPeriod | null,
  categories: readonly CategoryName[],
  tools: ReturnType<typeof createAnalysisTools>,
) {
  const topic = topicOf(question, categories);
  const execute = tools.aggregate_metrics.execute;
  if (!period || !topic || !execute) return null;
  // A count has no metric: the tool counts the category's activities.
  const first = topic.counted ? 'count' : 'sum';
  const input = (agg: 'sum' | 'avg' | 'count') => ({
    ...(topic.metric ? { metric: topic.metric } : {}),
    agg,
    from: period.from,
    to: period.to,
    ...(topic.category ? { category: topic.category } : {}),
  });
  const totals = async (agg: 'sum' | 'avg' | 'count') =>
    (await execute(
      input(agg),
      // Called by code, not the model: no call ID or messages of its own.
      { toolCallId: `computed-${agg}`, messages: [], context: {} } as never,
    )) as Totals;
  const sum = await totals(first);
  // A fixed topic's category the person doesn't use says nothing about the question; one of
  // their own categories with nothing in the period does.
  if (topic.category && !topic.counted && sum.rows === 0) return null;
  const all = { sum, average: topic.counted ? sum : await totals('avg') };
  return {
    line: factLine(topic, period, all),
    answer: plainAnswer(topic, period, all),
    /** The total as a lookup the model already made: what its rules ask facts to come from. */
    lookup: { toolName: 'aggregate_metrics', input: input(first), output: sum } satisfies Lookup,
  };
}

/**
 * The period's screen time, and code's whole answer when the question only asks a screen-time
 * number (docs/product/screen-time.md#6): *How much screen time today?*, *How long was I in VS
 * Code this week?*. Answered without a model, so app names never reach one.
 */
async function screenFacts(
  store: ClientStore,
  question: string,
  period: QuestionPeriod,
  categories: readonly CategoryName[],
) {
  const [totals, apps, projects] = await Promise.all([
    screenTotals(store, period.from, period.to),
    // Apps of the month before too, so an app with no time in the period is still named.
    knownScreenApps(store, addDays(period.from, -30), period.to),
    store.repos.projects.listActive(store.db),
  ]);
  const asked = screenQuestionOf(question, {
    apps,
    projects,
    otherTopic: topicOf(question, categories) !== null,
  });
  const plain = asked !== null && isPlainScreenQuestion(question, asked, PERIOD_WORDS);
  return { totals, ...(plain ? { answer: screenAnswer(asked, period, totals) } : {}) };
}

/**
 * The question, then code's lookups as tool calls the model already made, with their results: a
 * small model trusts a tool result over a line in the system prompt (analysis prompt version 7).
 */
function lookupMessages(question: string, lookups: Lookup[]): ModelMessage[] {
  const id = (index: number) => `prepared-${index + 1}`;
  return [
    { role: 'user', content: question },
    {
      role: 'assistant',
      content: lookups.map(({ toolName, input }, index) => ({
        type: 'tool-call' as const,
        toolCallId: id(index),
        toolName,
        input,
      })),
    },
    {
      role: 'tool',
      content: lookups.map(({ toolName, output }, index) => ({
        type: 'tool-result' as const,
        toolCallId: id(index),
        toolName,
        output: { type: 'json' as const, value: output as never },
      })),
    },
  ];
}

/** The gathered entries as what they are: entries read by their ref (the get_logs tool). */
function gatheredLookup(gathered: Gathered): Lookup {
  return {
    toolName: 'get_logs',
    input: { refs: gathered.entries.map((entry) => entry.ref) },
    output: gathered.entries.length
      ? gathered.entries
      : { found: 0, note: 'The app found no entries for this question by itself.' },
  };
}

/** Answers from the local database through read-only tools. Never writes entries. */
export async function ask(
  store: ClientStore,
  request: AskRequest,
  llm: LlmDeps,
): Promise<AskResult> {
  const { question, model, onText } = request;
  const adapter = PROVIDER_ADAPTERS[model.provider];
  const today = localDate(store.clock.now(), request.timeZone);
  const citations = createCitations();
  const startedAt = Date.now();
  const steps: AskStep[] = [];
  let firstTextMs: number | null = null;
  let computedMs = 0;

  let answer = '';
  let usage: LanguageModelUsage | undefined;
  let failure: unknown;
  const finish = (errorCode: string | null) =>
    llm.recordRun({
      rawLogId: null,
      purpose: 'analysis',
      provider: model.provider,
      model: model.model,
      latencyMs: Date.now() - startedAt,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
      ok: errorCode === null,
      errorCode,
    });

  // The privacy line: only a model on this PC may read private entries.
  const scope = { includePrivate: adapter.local };
  const tools = createAnalysisTools(store, {
    scope,
    today,
    citations,
    searchHistory: request.searchHistory,
  });

  const period = periodOf(question, today);
  // For counting a category the question names, and in the prompt so the model never spends a
  // pass on list_categories.
  const categoryNames = (await store.repos.categories.listActive(store.db, scope)).map(
    ({ slug, name }) => ({ slug, name }),
  );
  const categories = categoryNames.map((category) => category.slug);
  const computed = await computedFacts(question, period, categoryNames, tools);
  const screen = period ? await screenFacts(store, question, period, categoryNames) : null;
  computedMs = Date.now() - startedAt;
  const byCode =
    (computed !== null && isPlainTotalsQuestion(question, categoryNames)) ||
    screen?.answer !== undefined;
  let gathered: Gathered = { entries: [], searchedFor: [] };
  let lookups: Lookup[] = [];
  let gatheredMs = 0;
  if (byCode) {
    // The app's own total answers it: no model, so nothing to wait for and nothing to get wrong.
    answer = screen?.answer ?? computed?.answer ?? '';
  } else {
    lookups = await gatherLookups(store, { question, today, scope, tools });
    // The period's screen time among the facts, as the screen_time tool gives it.
    if (period && screen && hasScreenTime(screen.totals)) {
      lookups.push({
        toolName: 'screen_time',
        input: { from: period.from, to: period.to },
        output: screenToolOutput(screen.totals, { apps: adapter.local }),
      });
    }
    gathered = await gatherEntries(store, {
      question,
      period,
      today,
      timeZone: request.timeZone,
      scope,
      citations,
      searchHistory: request.searchHistory,
    });
    gatheredMs = Date.now() - startedAt - computedMs;
    await answerWithModel();
  }

  async function answerWithModel() {
    try {
      const result = streamText({
        model: await llm.resolveModel(model),
        system: buildSystem({
          today,
          weekday: weekdayOf(today),
          semanticSearch: request.searchHistory !== undefined,
          computed: computed?.line ?? null,
          categories,
        }),
        messages: lookupMessages(question, [
          ...(computed ? [computed.lookup] : []),
          ...lookups,
          gatheredLookup(gathered),
        ]),
        // With the slugs in the prompt, list_categories only costs a pass (Day 3 bench, run 2).
        tools: categories.length ? withoutCategoryList(tools) : tools,
        stopWhen: stepCountIs(MAX_STEPS),
        maxOutputTokens: MAX_ANSWER_TOKENS,
        // The last step must answer: no tools, and told so.
        prepareStep: ({ stepNumber, messages }) =>
          stepNumber === MAX_STEPS - 1
            ? {
                activeTools: [],
                toolChoice: 'none',
                messages: [...messages, { role: 'user', content: FINAL_STEP_NOTE }],
              }
            : undefined,
        temperature: model.temperature ?? 0,
        maxRetries: 0,
        timeout: model.timeoutMs ?? (adapter.local ? LOCAL_TIMEOUT_MS : CLOUD_TIMEOUT_MS),
        ...(request.abortSignal ? { abortSignal: request.abortSignal } : {}),
        ...(adapter.analysisOptions ? { providerOptions: adapter.analysisOptions } : {}),
      });

      // A pass runs from the end of the one before: the stream announces a pass only once the
      // model starts replying, so its thinking time comes before that.
      let stepStartedAt = Date.now();
      let stepTools: string[] = [];
      for await (const part of result.fullStream) {
        if (part.type === 'tool-call') {
          stepTools.push(part.toolName);
        } else if (part.type === 'finish-step') {
          steps.push({
            ms: Date.now() - stepStartedAt,
            inputTokens: part.usage.inputTokens ?? null,
            outputTokens: part.usage.outputTokens ?? null,
            tools: stepTools,
          });
          stepStartedAt = Date.now();
          stepTools = [];
        } else if (part.type === 'text-delta') {
          firstTextMs ??= Date.now() - startedAt;
          answer += part.text;
          onText(normalizeCitations(answer));
        } else if (part.type === 'finish') {
          usage = part.totalUsage;
        } else if (part.type === 'error') {
          failure = part.error;
        } else if (part.type === 'abort') {
          // The timeout ends the stream without an error. Nothing in the app cancels an Ask yet.
          failure ??= modelTimeoutError();
        }
      }
      if (failure) throw failure;
      if (!answer.trim()) throw new LlmError('llm_refused', 'The model returned no answer');
    } catch (thrown) {
      const error = toLlmError(thrown, adapter);
      await finish(error.code);
      throw error;
    }
    await finish(null);
  }

  answer = citations.withoutInvented(normalizeCitations(answer));
  onText(answer);
  const cited = citations.citedIn(answer);
  const logs = await store.queries.logsById(
    store.db,
    cited.map((item) => item.rawLogId),
    { includePrivate: true },
  );
  const byId = new Map(logs.map((log) => [log.id, log]));
  const sources = cited.flatMap(({ number, rawLogId }) => {
    const rawLog = byId.get(rawLogId);
    return rawLog ? [{ number, rawLog }] : [];
  });
  await store.recordAsk({ question, answer, citedIds: sources.map((s) => s.rawLog.id) });
  const timing: AskTiming = {
    computedMs,
    gatheredMs,
    gathered: gathered.entries.length,
    firstTextMs,
    totalMs: Date.now() - startedAt,
    byCode,
    steps,
  };
  // Durations, counts and tool names only (CLAUDE.md rule 11).
  log.info('answered', {
    byCode,
    steps: steps.length,
    stepMs: steps.map((step) => step.ms),
    inputTokens: steps.map((step) => step.inputTokens),
    tools: steps.map((step) => step.tools.join('+') || '-'),
    computedMs,
    gatheredMs,
    gathered: gathered.entries.length,
    firstTextMs,
    totalMs: timing.totalMs,
  });
  request.onTiming?.(timing);
  return { answer, sources };
}
