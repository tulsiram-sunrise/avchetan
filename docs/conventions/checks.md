# What checks each rule

Every rule in [CLAUDE.md](../../CLAUDE.md) and these conventions is checked by a tool where a tool can check it, and otherwise by a line in the `code-reviewer` agent (`.claude/agents/code-reviewer.md`), which reads each change against this list ([R37](../open-questions.md#resolved)). `pnpm check` runs the local checks before a commit; CI runs them all on every push.

## Checked by tools

| Rule | Check |
|---|---|
| Formatting, import order, no `any`, no `console.*`, named exports only, `import type`, no import cycles | Biome (`pnpm lint`) |
| File names `kebab-case` (Expo Router's `[id]`, `_layout` and `(tabs)` are allowed) | Biome `useFilenamingConvention` (`pnpm lint`) |
| Packages stay platform-free (no `node:*`, `@tauri-apps/*`, `expo*`, `react-native*`, apps) | Biome `noRestrictedImports` on `packages/**/src` (`pnpm lint`) |
| Package direction `shared ← db ← {core, sync} ← apps` | `tooling/scripts/check-package-imports.ts` (`pnpm lint`) |
| TypeScript strict | `pnpm typecheck` |
| Files ≤ ~300 lines | `pnpm size:check` (`tooling/size-baseline.json`) |
| Functions simple enough to read: Biome's cognitive complexity ≤ 15 | `pnpm complexity:check` (`tooling/complexity-baseline.json`) |
| No `new Date()` for stored values: the time comes from `clock.now()` | `pnpm standards:check` (`wall-clock`) |
| AI SDK code only in `packages/core` (imports, and dependencies outside dev) | `pnpm standards:check` (`vendor-ai`) |
| No model names in source: only in `presets.json` and settings | `pnpm standards:check` (`model-id`) |
| `index.ts` only for a package's `exports` | `pnpm standards:check` (`barrel`) |
| No content, secrets or `error.message` in log fields at `info` and up | `pnpm standards:check` (`log-content`) |
| No solid red button made by hand: the shared one has its bin and its question ([UI](ui.md#buttons)) | `pnpm standards:check` (`danger-button`) |
| Rust: `rustfmt`, clippy clean, log with the `log` crate (no `println!`, `eprintln!`, `dbg!`), no `unwrap()`/`expect()` outside start-up | `cargo fmt --check`, `cargo clippy -D warnings` with `[lints.clippy]` in `Cargo.toml` (tests may unwrap: `clippy.toml`) |
| Both schema dialects match the spec; no UNIQUE on synced tables | `schema-parity.test.ts` |
| Migrations bundled and up to date; they keep earlier rows | `migrations.test.ts`, `migrations-with-rows.test.ts` |
| Every repository write bumps `updated_at`, sets the device and enqueues the outbox in the same transaction; reads hide deleted rows | `repos/invariants.test.ts` |
| Every error code a user can see has help and a guide section | `pnpm errors:check` |
| Every control has a name a screen reader can say, and every radio, tab or checkbox says whether it is chosen | `pnpm a11y:check` |
| Doc links and anchors resolve | `pnpm docs:check-links` |
| Production dependencies AGPL-compatible | `pnpm licenses:check` |
| No secrets in git | gitleaks (pre-commit when installed, and CI over the full history) |
| Known vulnerabilities | `pnpm audit --prod`, `cargo audit` (CI, and nightly on `master`) |
| Every commit signed off | CI's DCO job |
| App version the same everywhere | `pnpm version:check` |

A deliberate exception is written down with its reason, next to the check: `exceptions` in `size-baseline.json`, `EXCEPTIONS` in `tooling/scripts/check-standards.ts`, `#[allow(…, reason = "…")]` in Rust. The two baselines list what was already there when their check came in; listed files may only get smaller or simpler, and `--update` lowers them after a split.

## Checked by the reviewer

These need judgement, so the `code-reviewer` agent checks them:

- Capture never awaits the network; no transaction is held across a network call.
- Synced tables are written only through repositories; no hard deletes (except the purge of already deleted screen time, [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)); every read uses `live()`; no raw SQL in the apps; settings only through `defineSetting`.
- `newId()` for new rows, `derivedId()` for rows derived from others.
- `Date.now()` only for durations, never for a stored value.
- Zod at every boundary (LLM output, sync, HTTP, settings, env, IPC); types inferred, not written twice.
- Errors: `AppError` subclasses with a stable code, `Result` at boundaries, no swallowed error (one ignored on purpose is logged at `debug` with the reason).
- `async`/`await` rather than `.then` chains; no floating promise (`void` with a comment when meant).
- An `as` cast has a comment saying why it is safe.
- Log content at `debug` only, and only IDs, counts and durations above it (the tool catches the common field names, not every one).
- Components read through query hooks and write through mutation hooks, never the database directly.
- Rust commands are thin and return `Result<T, CommandError>`; platform code sits behind `#[cfg(target_os)]` with a stub.
- Naming ([naming](naming.md)), one concept per file, tests that sync and extraction changes need ([testing](testing.md)).
- User-visible changes update the [user guide](../user-guide/README.md); every error has a fix and a guide link.
- No personal data in code, fixtures or docs.
