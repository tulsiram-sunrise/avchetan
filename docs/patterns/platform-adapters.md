# Pattern: Platform adapters

**Use when:** code in `packages/*` needs something that differs per platform (SQLite driver, secrets, fetch, network status, timers).

**Why:** packages must run unchanged in the Tauri webview, React Native/Hermes, Node (server) and Vitest. Importing `@tauri-apps/*` or `expo-*` in a package breaks the others.

## Shape

```ts
// packages/shared/src/adapters.ts (contracts only)
export interface SecretStore {
  get(name: SecretName): Promise<string | null>;
  set(name: SecretName, value: string): Promise<void>;
  delete(name: SecretName): Promise<void>;
}
export interface NetworkMonitor {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}
export type HttpFetch = typeof fetch;
export interface Scheduler {
  every(ms: number, task: () => void): Cancel;
  after(ms: number, task: () => void): Cancel;
}

// packages/core — receives deps, never imports platforms
export function createPendingProcessor(deps: {
  store: ClientStore; llm: LlmDeps; network: NetworkMonitor; scheduler: Scheduler; …
}): PendingProcessor { /* … */ }

// apps/desktop/src/platform/index.ts — composition root (shortened)
export function createTauriPlatform(call: Invoke = invoke): Platform {
  return {
    sqlite: createTauriSqliteExecutor(call),
    secrets: new TauriSecretStore(call),    // invoke('secret_get', …)
    network: new BrowserNetworkMonitor(),
    scheduler: new TimerScheduler(),
    fetch: fetchVia(false),                 // src/native/http.ts: through Rust
    hub: createHub(call), voice: createVoice(call), lock: createLock(call), …
  };
}
```

Each app has exactly **one composition root** (`src/platform/index.ts` + `src/app-services.ts`) that builds adapters and wires packages (db → repos → sync engine → pending processor). Components get services via a React context, not by importing singletons from deep paths.

## Another package as an adapter: `HubClient`

`core` may not import `sync` (`shared ← db ← {core, sync} ← apps`), yet Ask, the daily brief and command reading must ask the hub when it answers for this device. So `core` defines a small `HubClient` interface (`packages/core/src/device/hub-client.ts`: `isSetUp`, `ask`, `brief`, `command`, `search`), `@avchetan/sync` implements it with `createHubClient()` without importing core (TypeScript checks the shape where the app passes it in), and each app builds one `DeviceDeps` in its composition root (`src/services/device.ts`: store, platform, hub client, time zone, and the words its messages use, such as "this PC" and where models are chosen). `askQuestion`, `createDeviceBriefMaker` and `readCommand` in core take that, and models are wired once by `llmDepsFor(store, platform)`. Tests in core pass a fake `HubClient`.

## Test adapters

`@avchetan/shared/testing` provides `MemorySecretStore`, `FakeNetworkMonitor` (toggle online), `ManualScheduler` (tick by hand), `createTestClock()`; `@avchetan/db/testing` provides `openTestStore()` (a migrated, seeded client store on in-memory `node:sqlite`).

## Pitfalls

- Leaking platform types into package signatures (e.g. a Tauri `Window` param). Use plain data.
- Hidden globals: `navigator.onLine`, `window`, `process.env` inside packages → pass via adapters/config.
