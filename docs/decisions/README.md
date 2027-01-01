# Architecture Decision Records

Short records of significant decisions: context, decision, consequences. Accepted ADRs are never rewritten — a new ADR supersedes an old one (update the old one's status line only).

| # | Title | Status |
|---|---|---|
| [0001](0001-tauri-v2-for-desktop.md) | Tauri v2 for the desktop dock | Accepted |
| [0002](0002-expo-android-first.md) | Expo (React Native), Android first | Accepted |
| [0003](0003-pnpm-turborepo-monorepo.md) | pnpm + Turborepo monorepo, TypeScript everywhere | Accepted |
| [0004](0004-outbox-sync-lww.md) | Custom outbox sync with Last-Write-Wins | Accepted |
| [0005](0005-server-cursor-and-tombstones.md) | Server-issued pull cursor and soft-delete tombstones | Accepted |
| [0006](0006-uuidv7-and-deterministic-ids.md) | UUIDv7 for new rows, UUIDv5 for derived rows | Accepted |
| [0007](0007-drizzle-dual-dialect-schema.md) | Drizzle with dual-dialect schemas and a parity test | Accepted |
| [0008](0008-vercel-ai-sdk-provider-agnostic.md) | Vercel AI SDK; model IDs are configuration | Accepted |
| [0009](0009-single-structured-extraction-output.md) | One structured extraction output instead of two tools | Accepted |
| [0010](0010-device-first-extraction-server-fallback.md) | Device-first extraction with server fallback | Accepted |
| [0011](0011-logical-foreign-keys.md) | Logical (unenforced) foreign keys on synced tables | Accepted |
| [0012](0012-server-side-vector-search.md) | Server-side vector search with pgvector | Accepted |
| [0013](0013-biome-for-lint-and-format.md) | Biome for TS lint and format | Accepted |
| [0014](0014-portable-server-hosting-deferred.md) | Portable server; hosting choice deferred | Accepted |
| [0015](0015-dynamic-categories.md) | Dynamic categories: LLM-determined and user-defined | Accepted |
| [0016](0016-deployment-modes-home-hub.md) | Deployment modes: Standalone, Home Hub, Cloud | Accepted |
| [0017](0017-self-hostable-guided-setup.md) | Anyone can self-host: guided setup and user documentation | Accepted |
| [0018](0018-open-source-agpl-github.md) | Open source (AGPL-3.0) on GitHub, docs on GitHub Pages, signing at public release | Accepted; signing part superseded by 0026 |
| [0019](0019-desktop-sqlite-own-commands.md) | Desktop SQLite through the app's own Rust commands, not tauri-plugin-sql | Accepted |
| [0020](0020-free-first-provider-adapters.md) | Free providers first, behind small provider adapters | Accepted |
| [0021](0021-server-organizes-as-a-device.md) | The server organizes entries as one more device | Accepted |
| [0022](0022-hub-answers-on-its-device.md) | The hub answers questions on its own device | Accepted |
| [0023](0023-free-cloud-supabase-render.md) | Recommended free cloud: Supabase Postgres + Render web service | Accepted |
| [0024](0024-hub-sidecar-node-single-executable.md) | The built-in hub is a Node single executable, stopped by closing its stdin | Accepted |
| [0025](0025-server-data-epoch.md) | A data epoch tells devices when a server's data went back in time | Accepted |
| [0026](0026-github-releases-unsigned-windows-first.md) | Releases on GitHub only; the Windows installer starts unsigned | Accepted |
| [0027](0027-corrections-from-synced-edits.md) | Correction examples come from synced edits | Accepted |
| [0028](0028-app-lock-device-auth.md) | App lock uses the device's own lock and leaves capture open | Accepted |
| [0029](0029-local-search-index.md) | Plain search uses a local full-text index that isn't synced | Accepted |
| [0030](0030-repeat-rules-json-own-engine.md) | Repeat rules are a Zod-checked JSON object, computed by our own code | Accepted |
| [0031](0031-routine-days-derived-rows.md) | A routine's days are derived rows made on the day, with a fixed early version | Accepted (its strict sync check of the rule superseded by 0032) |
| [0032](0032-sync-tolerates-unknown-values.md) | Sync passes on values it doesn't know, and sets aside rows it can't read | Accepted |
| [0033](0033-hub-proves-itself-before-the-token.md) | The hub proves it holds the token before a device sends it | Accepted; the token proof superseded by 0035 |
| [0034](0034-two-device-edits-keep-the-loser.md) | Edits made on two devices keep the losing version, and say so | Accepted |
| [0035](0035-protocol-2-encrypted-envelope.md) | Protocol 2: every request and reply sealed between the device's key and the hub's | Accepted |
| [0036](0036-recovery-key-age-identity.md) | The recovery key is an age post-quantum identity, carried to new devices sealed through pairing | Accepted |
| [0037](0037-making-a-new-recovery-key.md) | A new recovery key reaches every device sealed to its own key | Accepted |
| [0038](0038-screen-time-hourly-buckets.md) | Screen time is kept as synced hourly buckets and focus blocks, collected in Rust and recorded in TypeScript | Proposed |
| [0039](0039-screen-time-context-names.md) | Screen time keeps a project name per hour from editors, IDEs and design tools | Accepted |
| [0040](0040-themes-as-tokens-and-synced-preferences.md) | Themes are design tokens in one shared set; the theme syncs through a small preferences table | Accepted |
| [0041](0041-app-icons-synced-table.md) | App icons are small PNGs in a synced table, saved by the device that has the app | Accepted |
| [0042](0042-screen-goals-synced-table.md) | Screen time goals are a synced table; progress is worked out, never stored | Accepted |
| [0043](0043-folding-and-purging-screen-time.md) | Old screen time is folded into days, and its deleted rows are purged once every device has them | Accepted |
| [0044](0044-taught-recipes-synced-table.md) | Taught commands and shortcuts are checked data in a synced table, run by the command registry | Accepted |
| [0045](0045-encrypted-hub-data-folder.md) | The hub's PGlite folder is encrypted by our own file layer, with AES-XTS pages | Accepted |
| [0046](0046-day-plans-synced-tables.md) | A day plan is two synced tables; the AI reads the words and code places the items | Accepted |

## Template

```markdown
# NNNN — Title

- **Status:** Proposed | Accepted | Superseded by NNNN
- **Date:** YYYY-MM-DD

## Context
What forces are at play; what problem needs deciding.

## Decision
What we chose, stated plainly.

## Alternatives considered
- Option — why not.

## Consequences
What becomes easier/harder; follow-ups.
```
