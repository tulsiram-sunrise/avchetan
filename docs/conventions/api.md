# API Conventions (server HTTP + Tauri IPC)

## HTTP (server)

- Versioned prefix: `/v2` since v0.6.0 (protocol 2); `/v1` answers `426`. A breaking change gets a new prefix.
- JSON only, `camelCase` keys, UTF-8. Instants as ISO strings, local dates as `YYYY-MM-DD`.
- Request and response bodies are defined as Zod schemas in `@avchetan/sync/protocol` and validated on **both** sides (the routes read theirs with `routes/read-body.ts`).
- Auth: protocol 2, each device's own key; every route but health is a sealed `POST` ([ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md), [sync protocol](../architecture/sync-protocol.md#protocol-2-v060)).
- Every response carries `X-Request-Id`; server logs include it.
- Methods: `GET` for reads with no body, `POST` for everything else (no PUT/PATCH/DELETE needed — sync carries tombstones).

### Error shape

```json
{ "error": { "code": "validation", "message": "Human-readable summary", "details": { } , "requestId": "…" } }
```

| HTTP | `code` examples |
|---|---|
| 400 | `validation`, `device_key_invalid` |
| 401 | `unauthorized` (every refusal of a sealed request looks the same), `setup_secret_refused`, `pairing_code_refused` |
| 403 | `pairing_code_not_allowed`, `device_remove_not_allowed`, `recovery_key_not_allowed` (asked by a phone) |
| 409 | `device_limit`, `device_already_paired`, `device_not_removable`, `recovery_key_devices_changed` (LWW losses are not errors) |
| 413 | `payload_too_large` |
| 426 | `protocol_unsupported` |
| 429 | `rate_limited` (+ `Retry-After`) |
| 500 | `internal` (no stack traces in responses) |
| 503 | `unavailable` (database down), `busy`, `search_unavailable`, `ask_unavailable`, `brief_unavailable`, `command_unavailable`, `teach_needs_model` (no model for it) |

### Limits

Push ≤ 500 rows / 2 MB; other bodies ≤ 64 KB; pull page ≤ 500 rows; search at most 15 results (`MAX_SEARCH_RESULTS`).

## Tauri IPC

- Rust commands return `Result<T, CommandError>`; `CommandError` serializes as `{ code, message }`.
- The webview never calls `invoke` directly from components: typed wrappers in `apps/desktop/src/native/*.ts` call `invoke`, validate the result with Zod and convert errors to `AppError`.
- Events Rust → JS use `domain:event` names with Zod-validated payloads (`dock:shown { context? }`, `tick`).
- Capabilities grant the minimum permissions per window.

## Client HTTP usage

- All server calls go through `packages/sync`'s `ApiClient` (injected fetch, base URL, the device key from `SecretStore`, sealing, timeout, request ID, error mapping). No ad-hoc `fetch` to the server elsewhere.
- LLM provider HTTP goes only through `@avchetan/core` providers.
