# Code Style

## TypeScript

- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`. Shared base in `tooling/tsconfig.base.json`.
- ESM everywhere (`"type": "module"`). Workspace packages are consumed as **source** (`exports` → `./src/*.ts`); no build step for internal packages except the server bundle.
- **No `any`.** Use `unknown` + Zod parse. `as` casts only with a comment explaining why they're safe.
- Types come from Zod schemas (`z.infer`) or Drizzle (`$inferSelect`/`$inferInsert`); don't hand-write duplicates.
- Prefer `type` over `interface` except for adapter contracts meant to be implemented (`interface SecretStore`).
- Named exports only. Default exports only where required (Expo Router routes, `*.config.ts`).
- One concept per file; files ≤ ~300 lines — split when they grow. `pnpm size:check` enforces it (R36): a new `.ts`, `.tsx` or `.rs` file fails over 300 lines (Rust without its `#[cfg(test)]` block; tests, generated code and migrations aren't counted). Files that were larger when the check came in are listed in `tooling/size-baseline.json` and may only shrink: after splitting one, run `pnpm size:check --update`. Declarative files (schemas, registries, the core barrel, the demo seed) are named exceptions there, each with its reason; add one only for data, never for logic.
- Functions stay simple: Biome's cognitive complexity of 15 at most. `pnpm complexity:check` enforces it; functions that were over it when the check came in are listed by file in `tooling/complexity-baseline.json` and may only get simpler (`pnpm complexity:check --update` after simplifying one).
- `index.ts` barrels only at package roots (public API): a package's `exports` entries. Inside a package import by path.
- Pure functions for logic (normalization, LWW compare, date resolution) — easy to test. Side effects at the edges (repositories, adapters, workers).
- `async`/`await`, never raw `.then` chains. Never leave a floating promise — `void fn()` with a comment if fire-and-forget is intended (e.g. `void sync.schedule()` after capture).
- Dates: never `new Date()` for persisted values; use `clock` from `@avchetan/shared` ([time-and-ids](time-and-ids.md)).
- Comments explain *why*, not *what*. Public package APIs get a one-line TSDoc.

## React (desktop + mobile)

- Function components + hooks. Component files export one component, `PascalCase` name, file `kebab-case.tsx`.
- Data reads via TanStack Query hooks in `src/queries/*` (`useTodayTimeline`, `useOpenTasks`); writes via mutation hooks that call repositories. Components never touch the DB directly. Both query clients set `networkMode: 'always'`; keep it, since TanStack Query's default holds every read and save back while the device has no network.
- UI state (dock mode, draft, panel open) in Zustand stores in `src/stores/*`.
- Query functions and keys shared by both apps live in `packages/core/src/queries/` (`{ queryKey, queryFn }`, no React); the apps wrap them in `useQuery`. After any write or sync (`logs:changed` / `sync:done`) the app marks every query stale (`invalidateQueries()` with no key), so a new query needs no list of tables.
- Tailwind (desktop) / NativeWind (mobile) with the same design tokens: CSS variables in `apps/desktop/src/styles.css` on the PC, `apps/mobile/src/theme/tokens.json` on the phone (kept matching by hand).
- Accessibility: every interactive element keyboard-reachable on desktop; labels on icon buttons (`aria-label` on the PC; `accessibilityRole` plus `accessibilityLabel` or a `Text` inside on the phone, and `accessibilityLabel` on every `Switch` and `TextInput`); a radio, tab, checkbox or option says whether it is chosen (`aria-checked`/`aria-selected`, or `accessibilityState` on the phone); section names on the phone are headings (`accessibilityRole="header"`); an action reached by swiping also offered as an `accessibilityActions` entry. Don't turn off focus outlines or font scaling: the PC draws one focus ring for the keyboard (`styles.css`) and follows Windows' Text size; the phone follows Android's font size. `pnpm a11y:check` (in CI) fails on a control without a name or a choice without its state.

## Rust (`apps/desktop/src-tauri`)

- `rustfmt` default config, `clippy -D warnings` in CI.
- Thin: no business logic. Each command lives with its subject (`commands/<area>` for data, secrets, HTTP and the hub; `voice/`, `screen_time/`, `tray.rs`, `windows.rs`, … for the rest) and returns `Result<T, CommandError>`.
- No `unwrap()`/`expect()` outside `setup` initialization; errors map to `CommandError { code, message }`. No `println!`/`eprintln!`/`dbg!`: log with the `log` crate. Clippy enforces these (`[lints.clippy]` in `Cargo.toml`; tests may unwrap, `clippy.toml`); the start-up exception is an `#[allow(…, reason = "…")]`.
- Platform-specific code behind `#[cfg(target_os = "...")]` with a stub for other OSes.

## Formatting & lint

- **Biome** for TS/JS/JSON/YAML formatting and linting ([ADR-0013](../decisions/0013-biome-for-lint-and-format.md)): 2-space indent, single quotes, semicolons, trailing commas, line width 100. Markdown, `pnpm-lock.yaml` and generated migrations are excluded.
- Package boundaries are enforced by Biome's `noRestrictedImports` on `packages/**/src` (no `node:*`, `@tauri-apps/*`, `expo*`, `react-native*`, or app imports; tests are exempt). The direction between packages (`shared ← db ← {core, sync}`, tests included) is checked by `pnpm lint` (`tooling/scripts/check-package-imports.ts`), and import cycles by Biome's `noImportCycles`.
- Import order: node/builtins, external, `@avchetan/*`, relative — Biome organizes imports.
- Settings: declare each one with `defineSetting(key, schema, default)` from `@avchetan/db/sqlite` and use its `load` and `save`; there is no other way to read the `settings` table from app code. Tests that need a value the schema refuses use `writeRawSetting` from `@avchetan/db/testing`.
- File names are `kebab-case`, checked by Biome's `useFilenamingConvention`.
- `pnpm standards:check` checks the rules a search can find: no `new Date()` for stored values, AI SDK only in `packages/core`, no model names in source, barrels only for `exports`, no content in log fields. [What checks each rule](checks.md) lists every rule and its check.
- `pnpm lint` and `pnpm typecheck` must pass before commit (enforced by a pre-commit hook via `lefthook`, and CI).

## Dependencies

- Add dependencies to the narrowest workspace that needs them.
- Prefer well-maintained, small libraries; no new state/ORM/validation libraries beyond the chosen stack without an ADR.
- Pin exact versions (`saveExact: true` in `pnpm-workspace.yaml`); update deliberately.
- Dependency install scripts are blocked unless allowed under `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds <pkg>`); allow only what needs it.
