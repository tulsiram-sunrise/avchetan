# LLM Engine (`packages/core`)

Provider-agnostic layer for extraction, analysis, embeddings and transcription. Built on the Vercel AI SDK ([ADR-0008](../decisions/0008-vercel-ai-sdk-provider-agnostic.md)). Nothing outside `packages/core` imports a provider SDK.

## Providers

Free options come first ([ADR-0020](../decisions/0020-free-first-provider-adapters.md)). The paid providers and the OpenAI-compatible one arrived in v0.2.0 as **Preview** (`preview: true`): tested with recorded answers only, labelled in both apps, until a live run with a real key passes (`test:live`, `eval:extraction`).

| Provider id | Package | Auth | Notes |
|---|---|---|---|
| `groq` | `@ai-sdk/groq` | API key | Very low latency; free tier; good extraction slot |
| `ollama` | `@ai-sdk/openai-compatible`, `baseUrl` default `http://localhost:11434/v1` | none | Local/offline. On Android: LAN URL of the desktop |
| `google` | `@ai-sdk/google` | API key | Gemini. The free tier may use content to improve Google's products, so use it with made-up data only |
| `openai` | `@ai-sdk/openai` (Responses API) | API key | Paid. Embeddings too. Preview |
| `anthropic` | `@ai-sdk/anthropic` | API key | Paid. Claude. No embedding models. Native JSON-schema output for the models the SDK knows; others fall back to a tool call. Preview |
| `openai_compatible` | `@ai-sdk/openai-compatible`, `supportsStructuredOutputs` | optional key | Any service speaking OpenAI's API (OpenRouter, LM Studio, vLLM, …). `baseUrl` required (`model_url_required`), checked like Ollama's ([R23](../open-questions.md#resolved)). Preview |

Each provider is a `ProviderAdapter` (`packages/core/src/providers/adapters/`) registered in `PROVIDER_ADAPTERS`. An adapter holds only what differs between providers: `requiresApiKey`, `local`, `freeTierUsesContent`, `createModel`, and optional `optionalApiKey`, `needsBaseUrl`, `preview`, `structuredOptions`, `analysisOptions` and `classifyError`. OpenAI-style services report an empty balance as 429 `insufficient_quota` and Anthropic as a 400 "credit balance" message; both become `llm_no_credit`, which waits for the user like `llm_auth` instead of being retried as a rate limit. Ollama uses both option sets to turn thinking off, which is far too slow on a CPU. To add a provider: add its id to `LLM_PROVIDERS`, write one adapter, register it.

Besides real providers, a slot can be set to a **routing mode** for devices that can't or shouldn't call a model themselves ([deployment-modes](deployment-modes.md#llm-work-for-the-phone-delegate-to-hub)):
- extraction `delegate` — this device never extracts; the server does it immediately after sync;
- analysis `hub` — Ask questions go to the hub's `POST /v2/ask`, which answers with its own model and the same tools over its own device's copy of the data ([ADR-0022](../decisions/0022-hub-answers-on-its-device.md)), and streams the answer.

`createModel(config, { fetch, secrets })` in `packages/core/src/providers/registry.ts` is the **only** factory; apps reach it through `llmDepsFor(store, platform)` (`llm/llm-deps.ts`), which also records each call. It receives an injected `fetch` (desktop passes its fetch through Rust, `src/native/http.ts`, so calls don't hit webview CORS and reach only saved addresses; mobile passes `expo/fetch`; server passes Node fetch) and an injected `SecretStore`.

## Model slots

| Slot | Purpose | Requirements | Runs on |
|---|---|---|---|
| `extraction` | Raw log → structured result | Fast, cheap, reliable structured output | clients + server fallback |
| `analysis` | Ask mode, daily brief, weekly review | Strong reasoning, tool use, long context | clients (+ server for brief fallback) |
| `embedding` | Vectors for semantic search | Fixed dimension (ADR-0012) | server only |
| `transcription` | Voice → text (Phase 7, [voice-capture](../product/voice-capture.md)) | Whisper-class, on the device | desktop (whisper.cpp in the Rust shell), mobile (Android's on-device recognizer); no cloud transcription yet |

Slot config (non-secret, stored in `settings`):
```json
{ "extraction": { "provider": "groq", "model": "<model-id>", "temperature": 0, "timeoutMs": 20000 },
  "analysis":   { "provider": "anthropic", "model": "<model-id>", "timeoutMs": 90000 },
  "fallbacks":  { "extraction": [{ "provider": "google", "model": "<model-id>" }] } }
```
- **No model IDs in code.** Suggested pairs live in `packages/core/src/models/presets.json` (data, edited when providers release new models — check provider docs; the names in `original-docs/` are obsolete). Settings UI offers presets plus a free-text model field and a "Test" button.
- **Fallback chain:** if the primary extraction model fails with `llm_unavailable` (not validation, auth or rate limiting), try the next entry. Recorded in `llm_runs`.

## Secrets

`SecretStore` interface: `get(name)`, `set(name, value)`, `delete(name)`; names like `provider:anthropic:apiKey`, `sync:deviceKey`.
- Desktop: Rust commands backed by the `keyring` crate (Windows Credential Manager / macOS Keychain / Secret Service). The webview never persists keys; it fetches them per call and does not cache beyond the call.
- Mobile: `expo-secure-store` (Android Keystore-backed).
- Server: env vars `GROQ_API_KEY`, `GOOGLE_API_KEY`, … read once at startup through the validated env schema.
- Manual live check: `pnpm --filter @avchetan/core test:live` reads the same env vars from the terminal and sends one made-up sentence to each configured provider. It never runs in CI.

## Extraction

- Uses the SDK's **structured object output** (JSON-schema-constrained where the provider supports it; tool-call or JSON-mode fallback handled by the SDK) with the `ExtractionResult` Zod schema ([extraction-pipeline §3](extraction-pipeline.md#3-extraction-call)).
- Every structured call goes through `generateStructured` (`packages/core/src/llm/generate-structured.ts`), which owns the fallback chain, the single repair retry and run recording. The SDK's own retries are off (`maxRetries: 0`): the pending processor counts attempts and backs off.
- Errors are mapped by `toLlmError` without keeping the SDK error as `cause`, because SDK errors carry the request body (the user's log content).
- `temperature: 0`. Timeout 20 s by default (analysis 90 s; any local model 3 minutes, as a CPU is slow), unless the slot sets `timeoutMs`.
- Schema design rules (for cross-provider reliability):
  - Avoid `z.record(z.any())` at the top level — `metrics` is an array of `{key, value}` pairs that the normalizer folds back, plus a typed `exercises` array. Some providers reject open-ended objects in strict mode, and an object of every known key would make the model write dozens of nulls per activity.
  - All fields required-but-nullable rather than optional where strict modes need it (`dueDate: string | null`).
  - Short `.describe()` text on every field; examples belong in the prompt, not the schema.
  - Enums for roles and entity kinds. Categories are **not** an enum (they're dynamic, [ADR-0015](../decisions/0015-dynamic-categories.md)): the schema takes a string and the normalizer resolves it against the category table.
- Prompt files: `packages/core/src/prompts/extraction.v<N>.ts` exporting `{ version, system, buildUser(input) }`. Bump `EXTRACTION_PROMPT_VERSION` on any change that alters output; old versions stay for reproducibility.
- Prompt content outline: role; the current category list (slug, name, description) with the rule "prefer an existing category; propose a new one only if none fits, with a short name and one-line description"; date resolution rules relative to the provided "today" and timezone; metric registry; tag rules (reuse vocabulary, kebab-case, 0–5 tags, no tags that merely restate the category); task rules (verb-first, only forward-looking commitments); entity rules; "if nothing actionable, return skip"; 6–10 compact few-shot examples covering the seed categories, a new-category proposal, multi-item entries, relative dates, mixed languages.

## Analysis (Ask mode, briefs)

Uses `streamText` with tools, streaming the answer to the UI. Code gathers the likely entries first (`analysis/gather.ts`), so the model answers in the first pass or looks once more and answers in the second (`MAX_STEPS = 2`), at most 400 tokens a pass.

Read-only AI SDK tools over the device's own SQLite store, the same code on every device and on the hub's device (`createAnalysisTools` in `packages/core/src/analysis/tools.ts`; [analysis tools pattern](../patterns/analysis-tools.md)). `category` arguments are category slugs; `list_categories` lets the model discover them. Arguments marked `?` are optional; `from`/`to` are local dates.

| Tool | Args | Backing |
|---|---|---|
| `query_activities` | `category?`, `tag?`, `from?`, `to?`, `text?`, `limit?` | local SQL |
| `aggregate_metrics` | `metric?`, `agg` (`sum/avg/min/max/count`), `groupBy?` (`day/week/month`), `category?`, `tag?`, `from?`, `to?` | local SQL |
| `query_tasks` | `status` (`open/done/cancelled/overdue`), `from?`, `to?`, `tag?`, `limit?` | local SQL |
| `list_tags` | `prefix?` | local SQL |
| `list_categories` | — | local SQL |
| `streaks` | `category?`, `tag?` | local SQL |
| `search_history` | `query`, `from?`, `to?` | the hub's `/v2/search` (meaning search), offered only when the device has a hub; returns `unavailable` when it can't be reached |
| `query_entities` | `name?`, `kind?`, `topic?`, `limit?` | local SQL (Phase 7, [people and promises](../product/people-and-promises.md#ask)) |
| `query_commitments` | `person?`, `direction?` (`i_owe/owed_to_me/both`), `status?` (`open/done/overdue`), `limit?` | local SQL (Phase 7) |
| `search_entries` | `text`, `from?`, `to?`, `limit?` | the local search index ([ADR-0029](../decisions/0029-local-search-index.md)): every word, each from its start, over the original text, including entries that were never organized |
| `get_logs` | `refs[]` (up to 10 source numbers) | local SQL — fetch full text for citation |
| `screen_time` | `from`, `to` | local SQL: minutes on screen by project, focus blocks, minutes after 23:00 ([screen time](../product/screen-time.md)) |

Rules:
- Tool results are compact JSON (IDs, dates, titles, metrics, truncated text ≤ 500 chars) to keep context small.
- Tool results number each source entry and the system prompt requires citing those numbers, like `[3]`: shorter than IDs, and an invented number simply matches nothing. The UI lists the cited entries under the answer.
- **Private entries:** tools read with `includePrivate` only when the model is `local`, so nothing from a `!private` entry reaches a cloud model through a tool. The same scope applies to the extraction vocabulary: a `#tag` or name known only from private entries isn't sent either.
- The arithmetic is done in `analysis/compute.ts`, never by the model.
- **Totals worked out before the model answers** (v0.5.0, found in the test build: a small local model ignored `aggregate_metrics` and added up hours itself, wrongly, and took an old entry for "today"): `analysis/question-facts.ts` reads the period a question names (*today*, *this month*, *last 7 days*…) and the number it asks about (sleep, `spent`, distance, steps, water, calories, weight, work time), runs `aggregate_metrics` itself, and puts the result in the system prompt as one line to quote, with its sources, or *nothing recorded*. A question it doesn't understand gets no line, and the model uses the tools as before. Ask prompt 6.
- **Filters are in the query.** Dates, category, tag and task status narrow the SQL before its row limit, so an old match is never crowded out by newer rows that don't match. Totals read at most 5,000 rows; when they hit that, the result carries `onlyNewest` and a note, and the answer says the real number may be higher. `search_entries` with dates reads the entries that may belong to them (typed in the range in any time zone, or with an activity dated in it), then checks each one's own day; `search_history` asks the hub for entries saved from the range's start to a week after its end.
- Analysis tools are **read-only**. Writes happen only through Command mode with user confirmation.
- When offline and the analysis slot is a cloud model: Ask shows "offline — showing local stats" and runs a deterministic fallback (basic SQL summary) where possible.

## Embeddings

Server only. `embedText(texts[])` via the embedding slot. Input = raw log content + its extracted titles and tags (better recall than content alone), hashed (`content_hash`) to skip unchanged rows.

## Observability & cost

Every call records an `llm_runs` row (client) or structured log line (server): purpose, provider, model, latency, token counts, ok/error code. Settings shows a monthly token summary per provider.

## Error taxonomy

| Code | Meaning | Retry? |
|---|---|---|
| `llm_auth` | Invalid/missing key | No — prompt user |
| `llm_no_credit` | The account's balance is empty (OpenAI-style 429 `insufficient_quota`, Anthropic's "credit balance") | No — waits for the user like `llm_auth` |
| `llm_rate_limit` | 429 | Yes, honor `retry-after` |
| `llm_unavailable` | 5xx, timeout, network | Yes; try fallback model |
| `llm_invalid_output` | Schema validation failed after repair retry | Counts as attempt |
| `llm_refused` | Safety refusal / empty | Mark error, no auto retry |
| `llm_context_overflow` | Too long | Trim vocabulary and retry once |
