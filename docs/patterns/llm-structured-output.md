# Pattern: LLM structured output

**Use when:** you need typed data from a model (extraction, command interpretation, weekly findings).

## Shape

```ts
// packages/core/src/extraction/extract.ts (shortened)
const { output, provider, model } = await generateStructured(
  {
    purpose: 'extraction',
    rawLogId: rawLog.id,
    models: allowed,                         // the slot's model, then its fallbacks
    schema: extractionResultSchema,
    system: prompt.system,                   // versioned prompt module, prompts/extraction.v9.ts
    prompt: prompt.buildUser(input),
  },
  llm,                                       // LlmDeps: resolveModel, recordRun
);
return normalizeExtraction(result, { rawLog, vocabulary, llmMayCreate, model: `${provider}:${model}`, … });
```

- `generateStructured` (`packages/core/src/llm/generate-structured.ts`) is the **only** place that calls the AI SDK's object generation. For each model in turn it makes the call and, if the answer fails the schema (`llm_invalid_output`), one repair retry that sends the bad answer back with a request for corrected JSON. An unavailable model moves on to the next; any other failure stops, so a bad key or a rate limit reaches the caller's backoff. It maps SDK and provider errors to the [error taxonomy](../architecture/llm-engine.md#error-taxonomy) and records every call (`recordRun`: clients write `llm_runs`, the server a log line; never the prompt or answer). Keeping one wrapper isolates us from AI SDK API changes between major versions.
- The model's output is **never trusted** beyond the schema: run the normalizers (tags, metrics, dates, projects, entities) before writing anything. They also cap what the schema doesn't (`extraction/normalize.ts`: at most 20 activities or tasks, 5 tags each, titles 200 characters).
- A `!private` entry only goes to a model on the user's own hardware: `extract.ts` drops the others from `models` first.

## Schema guidelines

- Required + nullable instead of optional for strict providers.
- No open-ended `record<any>` at top level; use known optional keys + `extra: [{key, value}]`.
- Arrays carry no `max` in the schema; the normalizer caps them, so a long answer is cut instead of failing.
- Enums for every closed set; `.describe()` short and precise.
- Keep each schema beside the code that uses it (`extraction/schema.ts`, `commands/interpret.ts`, `analysis/weekly-review.ts`) and reuse its inferred type downstream.

## Pitfalls

- Letting the model decide explicit `#tags` or IDs — those are deterministic.
- Asking for dates without giving the anchor date + timezone.
- Changing a prompt without bumping its version (breaks fixture comparability and re-extraction).
