# Security & Privacy

Single user, but the data is intimate (health, moods, relationships) and API keys cost money. Treat both seriously.

## Secrets

| Secret | Desktop | Android | Server |
|---|---|---|---|
| LLM API keys | OS keychain (`keyring` crate via Rust command) | `expo-secure-store` | env vars |
| Device sync key (protocol 2) | OS keychain | `expo-secure-store` | env `HUB_SECRET_KEY` or its key file (the hub's key); `SYNC_TOKEN` is the setup secret |
| Recovery key ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)) | OS keychain (`recovery:key`; older keys `recovery:older`) | `expo-secure-store` | never: the hub keeps only its public half (`server_meta.recovery_recipient`), and a new key's copies sealed to each device's own key, which it can't open (`recovery_key_copies`, [ADR-0037](../decisions/0037-making-a-new-recovery-key.md)) |

- Never in SQLite, settings JSON, localStorage/AsyncStorage, logs, crash reports, exports, or git.
- `.env` is git-ignored; `.env.example` contains names only.
- Settings UI shows keys masked (last 4 chars) and offers "Test" without revealing.
- The export feature excludes secrets. From v0.6.0 an export is, by default, one AES-256 ZIP whose password is the recovery key; plain files only after a warning ([security spec §12](../product/security-v0.6.0.md#12-encrypted-exports)). On the PC, Rust reads the key for it from the keychain; the webview never passes it.
- The recovery key, and a pairing code that carries it, are copied on the PC as private clipboard content (kept out of Windows' clipboard history and cloud clipboard); the key is shown again only after Windows Hello or the phone's lock, when one is set up.

## Transport

- Cloud servers: HTTPS only.
- Clients refuse `http://` sync URLs except: `localhost`/`127.0.0.1`; Tailscale addresses (`100.64.0.0/10`, `*.ts.net`) — already WireGuard-encrypted; private LAN ranges (`10/8`, `172.16/12`, `192.168/16`; only plain four-number IPv4 addresses count, so a name such as `100.100.example.com` is a name and needs `https://`) **only** after the explicit "trust this home network" opt-in in the Home Hub wizard (the user is warned the token travels unencrypted on that Wi-Fi). A network security config can't name a home network's address in advance, so Android allows cleartext app-wide and the app enforces these rules itself (`assertSafeServerUrl` in `@avchetan/sync`), as the desktop's HTTP scope does for any host on port 8787.
- Ollama is never exposed beyond localhost by default (it has no authentication). Phones use it through the hub (`delegate` / `hub` slots). Direct phone → Ollama is an opt-in only over Tailscale. A model address the user types (an Ollama `baseUrl`) gets their entries, so plain `http://` is accepted only on this device, a private LAN range or Tailscale; anything else needs `https://` (`assertSafeModelUrl` in `@avchetan/core`, error `insecure_model_url`). Unlike sync there is no token to protect, so a private LAN needs no extra opt-in.
- **Addresses a device learns** (the hub's own report after a sync, the local network, the PC's Bluetooth broadcast) follow the same rules: Tailscale, or a home-network address only once a home network was trusted. A device sends its token to such an address only after the hub there proves it holds it ([ADR-0033](../decisions/0033-hub-proves-itself-before-the-token.md)).
- The pairing code (QR or *Copy as text*) holds a one-time code (10 minutes, stored hashed on the hub) and the hub's public key, no secret that lasts: shown only on demand, never saved as an image, never logged.
- **From v0.6.0 (protocol 2, [ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)):** no token travels. Every request and reply between a device and its hub is sealed with that device's own key, on every network, HTTPS or not; the rules above about which addresses a device will use stay. Private keys live only in Credential Manager, `expo-secure-store` or the hub's `HUB_SECRET_KEY`.
- **The PC only talks to addresses it saved** (since v0.6.0, [security spec §7](../product/security-v0.6.0.md#7-the-pc-only-talks-to-addresses-you-saved)): every request goes through Rust (`commands/http.rs`), which allows only the hub and AI addresses in the settings, Ollama on localhost, the hub this PC runs and (since v0.10.0, `GET` only) the one GitHub address with the latest version number, and refuses anything else with `address_not_allowed` ([desktop](../architecture/desktop.md#http)). The addresses are checked when saved too (`assertSafeServerUrl`, `assertSafeModelUrl`). The Tauri `http` plugin is no longer used.

## Server hardening

- Constant-time setup-secret comparison; no stack traces in responses.
- **Limits** (`apps/server/src/app.ts`, `rate-limit.ts`): every `/v2` body is capped (64 KB, a push 2 MB); requests are limited per device (60 a minute, pulls 600) and per network address (1,500 a minute, signed in or not, whatever device ID they name), and ended windows are dropped; a server takes 50 devices (`device_limit`); failed sign-ins from one address wait longer each time (up to 3 s) and are logged at `warn` by count, never a key, a secret or the address; the public health check asks the database at most once a second.
- **The setup secret** (`SYNC_TOKEN`) pairs PCs only, never syncs. One the server makes itself is saved to `SYNC_TOKEN_FILE` (owner-only, `/secrets` in Docker, outside the data that snapshots copy), never printed. The desktop hub gets a new one each time it is turned on. The guides make it up front (`SYNC_TOKEN`) where they can.
- A push that deletes 50 rows or more is logged at `warn` with its count. An answer that fails sends its code and a fixed message, never the provider's text; startup failures log a code.
- Least-privilege DB user (no superuser; extension created by migration owner once).
- Dependencies scanned: `pnpm audit --prod` (ignored advisories are listed with the reason under `auditConfig` in `pnpm-workspace.yaml`) and `cargo audit` for the desktop shell (fails on vulnerabilities; unmaintained or yanked crates deep in Tauri's tree are printed as warnings). CI runs each when its lockfile changes; `.github/workflows/audit-nightly.yml` runs both on `master` every night and opens or updates one issue, *Security advisories in dependencies (nightly audit)*, when either fails.
- **Pinned supply chain:** every GitHub Action is pinned by commit SHA (its version in a comment) and every container image by digest (`image:tag@sha256:…`); Dependabot (`.github/dependabot.yml`) proposes updates once a month. The Android signing key is readable only through the `android-signing` environment ([releasing](releasing.md#the-android-release-key)).

## Data sent to LLM providers

- Extraction sends the raw log text + vocabulary (tag names, project names, entity names) to the configured extraction provider. Ask sends questions and retrieved snippets to the analysis provider. Embedding sends log text to the embedding provider (from the server).
- The settings screen states this plainly per slot.
- `!private` / privacy rules route entries to local models only ([advancements §6](../product/advancements.md#6-new-privacy-local-routing)).
- Prefer provider settings that disable training on API data (most API tiers default to no training — verify per provider when configuring).

## Local data

- SQLite DB in the OS app-data directory (user-only permissions). On the PC it is encrypted with SQLCipher from v0.6.0: a random raw key in Credential Manager that only Rust reads (`db:key`, never sent to the webview), plus a copy encrypted to the recovery key next to the database ([ADR-0036](../decisions/0036-recovery-key-age-identity.md#the-pcs-database-day-14-2026-12-06)). Android relies on the OS's storage encryption. A hub's PGlite data is encrypted from v0.11.1, on a PC and in Docker, with a key in Credential Manager (`hub:server:data-key`, Rust-only) or `/secrets` and a copy encrypted to the recovery key ([ADR-0045](../decisions/0045-encrypted-hub-data-folder.md)); its device's working copy and daily snapshots are too. Until there is a recovery key, and for a hub run from the source without `HUB_DATA_KEY_FILE`, it stays readable. The guide still recommends BitLocker.
- **Backups are never plain** (v0.6.0, [ADR-0036](../decisions/0036-recovery-key-age-identity.md#backups-day-11-2026-12-04)): every backup a device, hub or server writes is an age file to the recovery key's public half, and code that makes one without a key fails with `backup_needs_recovery_key` instead of writing a plain copy. A plain copy needed on the way (`VACUUM INTO`, a decrypted copy to check) lives in the backups folder only for that step and is removed whatever happens.
- Context capture (window titles, clipboard) is opt-in per feature, has a deny-list of apps, and can be paused from the tray.
- Audio recordings deleted after transcription by default.

## Desktop app surface

- Tauri capabilities: minimum per window; no `shell` open of arbitrary URLs; CSP set in `tauri.conf.json` (no remote scripts).
- Rendering model output: treat as untrusted text — render Markdown with a sanitizing renderer, no raw HTML, links open in the external browser only after click.

## Prompt-injection awareness

Log content and retrieved snippets are user data, but clipboard/window titles can contain arbitrary third-party text. The analysis model has **read-only** tools; all writes go through Command mode with explicit confirmation. Extraction can only produce rows for the log being processed.
