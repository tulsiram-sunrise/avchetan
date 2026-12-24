# Pattern: Analysis tools

**Use when:** giving the analysis model access to user data (Ask mode, briefs, weekly review).

## Shape

The tools are AI SDK `tool()`s over a device's own SQLite store, built by `createAnalysisTools(store, { scope, today, citations, searchHistory? })` in `packages/core/src/analysis/tools.ts`. The same code serves every device: the PC, the phone, and a hub, which answers with its own server device's store ([ADR-0022](../decisions/0022-hub-answers-on-its-device.md)). The parts:

- `tool-context.ts`: what every tool shares (the store's queries and repos, the data scope, citing, date checks).
- `tools-entries.ts`: `list_categories`, `list_tags`, `search_entries`, `search_history` (only when a `searchHistory` is given), `query_activities`, `aggregate_metrics`, `get_logs`.
- `tools-tasks.ts`: `query_tasks`, `query_entities`, `query_commitments`, `streaks`, `screen_time`.
- `tool-helpers.ts`: limits (`MAX_LIST`, `MAX_TEXT`, …), clipping and citations.

```ts
// tools-entries.ts (shortened)
list_tags: tool({
  description: 'List known tags, optionally starting with a prefix.',
  inputSchema: z.object({ prefix: z.string().optional() }),
  execute: async ({ prefix }) => {
    const paths = await repos.tags.listRecentPaths(db, MAX_LIST, scope);
    return prefix ? paths.filter((path) => path.startsWith(prefix)) : paths;
  },
}),
```

`search_history` is the one tool that leaves the device: the hub's meaning search, injected by the app as a `SearchHistory` function. It returns `{ unavailable: true }` when the hub can't be reached, and its description tells the model to use `search_entries` then.

## Rules

- **Read-only.** No analysis tool writes. Actions are proposed as text/action chips and executed through the [command registry](command-registry.md) with confirmation.
- **The data scope decides what a tool sees.** Private entries are visible only when the model runs on this device or the hub (`scope`), never to a cloud model, whatever the question ([private entries](../product/private-entries.md)).
- Results are compact and bounded: summaries and IDs, text clipped to 500 characters (`MAX_TEXT`), lists capped (`MAX_LIST`). The model fetches whole entries with `get_logs(ids)`.
- Descriptions say *when* to use the tool (SQL for numbers, dates and tags; meaning search for fuzzy recall).
- Every answer cites entry IDs; `citations` keeps the ones tools returned, and invented ones are dropped before the answer is shown.
- A bad argument returns `{ error: '<what to send instead>' }` to the model, so it can adapt; tools never throw through the SDK loop.
- Code gathers the likely entries before the model starts (`gather.ts`), so an answer takes at most 2 passes (`MAX_STEPS` in `ask.ts`) and 400 tokens a pass.
- Keep the order of the tools: `createAnalysisTools` returns them in the order the model has always seen.
- New tools get a case in `tools.test.ts`.
