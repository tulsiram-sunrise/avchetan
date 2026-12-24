# @avchetan/shared — the bottom layer

The code every other package and both apps can use. It sits under `@avchetan/db`, `@avchetan/core` and `@avchetan/sync` (see [the architecture overview](../../../docs/architecture/overview.md)), so it imports none of them, nor the apps, nor any platform module. Its only dependencies are `zod` and `uuid`.

| Part | Files |
|---|---|
| **Basics every package needs:** IDs, the monotonic clock, local dates, `AppError` and `Result`, the logger, common Zod schemas, slugs | `ids.ts`, `clock.ts`, `dates.ts`, `calendar.ts`, `errors.ts`, `logger.ts`, `error-fields.ts`, `detailed-log.ts`, `schemas.ts`, `slug.ts` |
| **Platform contracts:** what each app passes in (keychain, fetch, network state, scheduler), and the job loop on top | `adapters.ts`, `standard-fetch.ts`, `network.ts`, `jobs/` |
| **What users see on both apps:** error help (`pnpm errors:check` keeps it in step with the guide), Setup check rows, display formatting, category colours, the time zone list | `error-help.ts`, `error-shown.ts`, `setup-check.ts`, `format.ts`, `category-colors.ts`, `time-zones.ts` |
| **Rules `db` needs but can't take from `core`:** the repeat rule (ADR-0030) and the app lock's settings and timings | `repeat-rule.ts`, `app-lock.ts`, `app-lock-timings.json` |
| **Test helpers** (`@avchetan/shared/testing`): a memory keychain, a fake network, a manual scheduler, a test clock, sequential IDs, a log sink | `testing/` |

## What belongs here

Put code here only when it has no platform code and one of these is true:

- `@avchetan/db` needs it. `db` can import only this package, which is why the repeat rule and the app lock live here and not in `core`.
- Two or more of `db`, `core` and `sync` need it, or both apps need it and no higher package owns the subject.

Anything else goes in the package that owns the subject: extraction and prompts in `core`, tables and queries in `db`, the hub and the wire protocol in `sync`. Never put user content in an error's `message` or a log line (see [errors and logging](../../../docs/conventions/errors-and-logging.md)).

`app-lock-timings.json` is read by this package's tests and by the Rust lock's tests (`apps/desktop/src-tauri/src/app_lock.rs`), so the PC's lock waits as long as the phone's. Change both sides together.

Tests: `pnpm --filter @avchetan/shared test` (in `avchetan-code/`).
