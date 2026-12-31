# Deployment Modes

Avchetan must be usable **without paying for any cloud service**. A user with a capable PC (running Ollama) and an Android phone can run the entire system — sync, LLMs, embeddings, semantic search — at home. Decision: [ADR-0016](../decisions/0016-deployment-modes-home-hub.md).

All three modes use the **same code**. The difference is only where the server runs, which database driver it uses, and which providers fill the model slots. The user picks a mode in a first-run setup wizard and can switch later.

| | Standalone | Home Hub | Cloud |
|---|---|---|---|
| Server | none | on the user's PC | hosted (VPS / managed) |
| Server DB | — | embedded PGlite (default) or Postgres | Postgres + pgvector |
| LLMs | Ollama on the same machine, or cloud keys | Ollama on the hub PC (fully local) and/or cloud keys | cloud keys and/or Ollama |
| Cross-device sync | ✗ | ✓ (LAN; anywhere via Tailscale) | ✓ anywhere |
| Semantic search | ✗ | ✓ | ✓ |
| Server fallback extraction | ✗ | ✓ | ✓ |
| Monthly cost | 0 | 0 (electricity) | hosting + API usage |
| Privacy | data on one device | **nothing leaves the house** if all slots use Ollama | depends on providers |

## 1. Standalone

A single device (desktop or phone) with no server configured. Everything in the device's local DB works: capture, extraction, timeline, tasks, Ask with SQL tools, daily brief. The sync engine and `search_history` tool report "not configured". A device can later be connected to a hub or cloud server — its whole history is pushed on first sync (it's all in the outbox / bootstrap path).

## 2. Home Hub

```
                        ┌──────────── User's PC (the "hub") ────────────┐
                        │  Ollama  :11434   extraction / analysis /     │
                        │                   embedding models (GPU)      │
                        │  Avchetan server :8787  (Hono + PGlite + pgvector│
                        │                     workers: embed, fallback, │
                        │                     brief, /v2/ask)           │
                        │  Avchetan desktop app → syncs to localhost       │
                        └──────────────▲──────────────────▲─────────────┘
                     home Wi-Fi (LAN)  │                  │  Tailscale (anywhere)
                                       │                  │
                                ┌──────┴──────────────────┴──┐
                                │  Android phone (Avchetan app) │
                                │  sync + delegated LLM work │
                                └────────────────────────────┘
```

### What runs on the hub PC

- **Ollama** (native install, uses the GPU). It never needs to be exposed to the network: only the Avchetan server talks to it, over `localhost`.
- **Avchetan server** — the same `apps/server`, with `SERVER_PROFILE=hub`:
  - `DB_DRIVER=pglite` → embedded Postgres (PGlite, WASM) stored in a data directory, with the `vector` extension. No Docker, no separate database install. Same Drizzle `pg` schema and migrations as cloud mode — no third dialect.
  - Models come from env: `EXTRACTION_PROVIDER`/`_MODEL`, `ANALYSIS_PROVIDER`/`_MODEL`, `EMBEDDING_PROVIDER`/`_MODEL` (usually `ollama`, with `OLLAMA_BASE_URL` defaulting to `http://localhost:11434`). The desktop app sets them from Settings → Hub & sync; with no provider the hub organizes nothing and devices do it themselves. Suggested models are in `presets.json`.
- **Desktop app** — syncs to `http://localhost:8787`; its own extraction slot can use Ollama directly (local, instant).

How the server process is started (two delivery options):
1. **Built into the desktop app ("Hub mode" toggle)** — the desktop app ships the server as a **sidecar** executable (Tauri `externalBin`, the server bundled as a single Node executable) and starts/stops it with the app. Settings show its status, logs and data folder. This is the target experience for non-technical users.
2. **Manual / headless** — `pnpm --filter @avchetan/server start:hub` or `docker compose -f deploy/home-hub/compose.yml up` (for an always-on box such as a home server or a second PC without the desktop app).

### How the phone reaches the hub

| Where the phone is | Path | Notes |
|---|---|---|
| Home Wi-Fi | `http://<pc-lan-ip>:8787` | Windows firewall rule for port 8787 on *Private* networks only (setup wizard explains/creates it) |
| Anywhere | Tailscale: `http://<pc-name>.<tailnet>.ts.net:8787` (or HTTPS via `tailscale serve`) | Free personal plan; WireGuard-encrypted; no port forwarding. Recommended |
| Anywhere (alternative) | Cloudflare Tunnel / ZeroTier | A tunnel exposes the server publicly → HTTPS required (every request is already sealed with the device's key) |
| Hub unreachable | — | Phone keeps working offline; syncs when it next reaches the hub |

The phone stores an **ordered list of server URLs** (`sync.serverUrls`, e.g. LAN first, Tailscale second) and uses the first that answers `/v2/health`. The sync cursor and outbox are per server identity (`/v2/health` returns a stable `serverId`), not per URL.

### Pairing (no typing of tokens)

Since v0.6.0 ([security spec §4](../product/security-v0.6.0.md#4-pairing), [ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)) each device pairs with its own key. A paired PC → Settings → Hub & sync → Sync → *Pair a phone or PC* shows a one-time code as a QR (made on demand and drawn from its squares, never stored as an image), with *Copy as text* for a second PC or a phone that can't scan:
`avchetan://pair?v=2&server=<serverId>&urls=<lan>,<tailscale>&hub=<hub public key>&code=<pairing code>`
The PC asks the hub for `serverId` and the addresses (`/v2/pairing`: the hub's own IPv4 addresses, home network first, Tailscale last, without adapters named as virtual; `PAIRING_URLS` overrides, e.g. in a container) and for a code (`/v2/pairing-codes`: one use, 10 minutes, stored hashed; only a PC paired with its own key gets one). The other device scans or pastes it (whitespace a chat app added is dropped), tries every address at once, keeps those where `/v2/health` answers with the same `serverId` and proves it holds the code's hub key (plus Tailscale ones, for away), makes its key pair, sends its public key with the code (`/v2/pair`), keeps the private key in secure storage, saves the URLs and syncs (`pairWithLink` in `@avchetan/sync`). A PC can also pair with a server's address, its public key (from its setup guide or log) and its setup secret (`SYNC_TOKEN`; `pairWithSetupSecret`), and the desktop pairs with the hub it runs itself over loopback (`pairWithOwnHub`). A device that synced before v0.6.0 has addresses but no key and shows *pair again* (`pair_again`).

### LLM work for the phone: "delegate to hub"

The phone can't run Ollama models itself. In Home Hub mode its model slots default to **delegate**:

- **Extraction (delegate):** the phone captures and syncs; it does not call any LLM. The device is registered with `extraction_mode = 'delegate'`, so the hub's server device ([ADR-0021](../decisions/0021-server-organizes-as-a-device.md)) processes its logs **immediately** (grace period 0 for that device) instead of after 15 minutes. Results sync back within seconds when connected. Offline on the phone → logs stay *pending* and are processed as soon as it reaches the hub.
- **Ask (hub):** the phone sends the question to `POST /v2/ask`; the hub runs the analysis model (Ollama) with the same tools over its own server device's copy of the data, plus its vector search ([ADR-0022](../decisions/0022-hub-answers-on-its-device.md)), and streams the answer back. Offline → Ask falls back to local SQL summaries.
- **Embeddings / semantic search:** always on the hub.
- Optional alternative per slot: call Ollama on the hub directly (`ollama` provider with the hub URL) — discouraged, because Ollama has no authentication; only acceptable over Tailscale.
- Cloud keys remain possible on the phone for any slot (mix-and-match).

The desktop app on the hub PC normally runs its own extraction (local Ollama, `extraction_mode = 'self'`), which is faster than going through the server.

### Hardware guidance (indicative — validate with `pnpm eval:extraction`)

| Slot | What matters | Rough guide |
|---|---|---|
| Extraction | Reliable JSON output, speed | A small instruct model (≈ 7–9B, 4-bit) on a GPU with ~8 GB VRAM gives a few seconds per log; CPU-only works but is slow (still fine — capture never waits) |
| Analysis | Reasoning, tool use | Larger models (≈ 14B+) need ~12 GB+ VRAM; smaller models work with simpler answers |
| Embedding | Fixed dims | A dedicated embedding model (small, CPU-friendly) |

Model IDs are never hard-coded; the setup wizard lists models installed in Ollama (`GET /api/tags`) and suggests presets from `presets.json`.

### Operational notes

- **PC sleep:** while the hub sleeps, phones queue locally. The wizard offers to keep the server running in the tray and to prevent sleep while plugged in; Wake-on-LAN is out of scope.
- **Encrypted data** (v0.11.1, [ADR-0045](../decisions/0045-encrypted-hub-data-folder.md)): a hub on a PC or in Docker encrypts its PGlite folder and its working copy once a device has set the recovery key's public half. A hub run from the source does when `HUB_DATA_KEY_FILE` is set. The key is in Credential Manager or `/secrets`, with a copy sealed to the recovery key in the folder.
- **Backups:** the hub is the sync point, but every device also holds a full copy. Once per local day the server writes an encrypted backup to `BACKUP_DIR` (outside the data directory so snapshots never nest), keeping 7 (`apps/server/src/backups/`): a PGlite hub a snapshot of its data directory (`dumpDataDir('gzip')` → `hub-YYYY-MM-DD.tar.gz.age`), a Postgres server a `pg_dump` (gzip → `avchetan-YYYY-MM-DD.sql.gz.age`; the image carries `postgresql-client-18`). Each is an age file to `server_meta.recovery_recipient`, checked by opening it with its own file key, and none is made until a device has set that recipient ([ADR-0036](../decisions/0036-recovery-key-age-identity.md#backups-day-11-2026-12-04)). `BACKUPS_ENABLED` defaults to on for PGlite and off for Postgres (Render's disk doesn't last; `deploy/cloud` turns it on). `restore:hub <file> [key file]` unpacks a snapshot into an empty `PGLITE_DATA_DIR`; the desktop app passes its keys to the restoring process in `RESTORE_RECOVERY_KEYS`.
- **Scale:** PGlite is single-connection; fine for one user. Switching a hub to real Postgres later = start a server with `DB_DRIVER=postgres` and pair the devices with it: they push everything they hold.
- **Moving from Home Hub to Cloud:** point devices at the new server via re-pairing; devices bootstrap from cursor 0 and push their outbox; or migrate the DB dump.

## 3. Cloud

As described in [server.md](server.md): container + Postgres with pgvector, HTTPS, provider keys in env. Hosting choice remains deferred ([ADR-0014](../decisions/0014-portable-server-hosting-deferred.md)).

## Configuration surface (summary)

| Setting | Where | Values |
|---|---|---|
| `setup.mode` (the first-run choice) | all devices (wizard) | PC: `standalone`, `hub`, `connect`; phone: `standalone`, `connect` |
| `sync.serverUrls` | clients | ordered list |
| Hub mode on/off, port, data dir | desktop | sidecar control |
| Slot provider per device | clients | `ollama`, cloud providers |
| `analysis.mode` | client `settings` (local) | `self` \| `hub`: `hub` sends Ask to `POST /v2/ask` ([ADR-0022](../decisions/0022-hub-answers-on-its-device.md)) |
| `extraction.mode` | client `settings` (local) | `self` \| `delegate`: `delegate` gives the device's processor no model and registers it as `delegate`; the sync engine registers again when it changes |
| `DB_DRIVER` | server env | `postgres` \| `pglite` |
| `PGLITE_DATA_DIR` | server env | path |
| Per-device `extraction_mode` | server `devices` table | `self` \| `delegate` |
