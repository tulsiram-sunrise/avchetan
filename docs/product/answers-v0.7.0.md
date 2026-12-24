# Faster and clearer answers (v0.7.0)

> **Status: released in v0.7.0; planned 2026-12-11** ([roadmap v0.7.0](../roadmap.md#v070--faster-and-clearer-answers)). The decisions ([R30](../open-questions.md#resolved)) were made one at a time on 2026-12-11. Each day below is its own branch and pull request.

## Why

Four gaps are left after v0.6.0:
- **A lost device keeps the recovery key.** Every device holds the same key, and **Remove** stops a device's sync key but not its recovery key. Until now the guide's only advice was to watch where backups and exports go ([If a device was lost or stolen](../user-guide/pair-your-phone.md#if-a-device-was-lost-or-stolen)). This was found in the v0.6.0 security review (2026-12-06).
- **Ask from the phone is slow on a Home Hub.** The hub's Ollama runs on the CPU, and the model looks things up itself: up to 6 passes (`MAX_STEPS` in `packages/core/src/analysis/ask.ts`), each a full pass over a prompt that grows with every lookup. An answer can take several minutes.
- **Answers mix what you wrote with what the model thinks.** Ask, the daily brief and the weekly review put a fact from an entry and the model's own guess in the same sentence, with nothing to tell them apart.
- **The hub's own device starts from nothing.** The server device ([ADR-0021](../decisions/0021-server-organizes-as-a-device.md)) keeps every synced row in an in-memory SQLite database and pulls the whole history again at every start. Its memory grows with the history, and Ask, the brief and fallback extraction lag behind after every restart.

It all still works with zero paid services: nothing here needs a cloud model or a paid host.

## What's in it

| Day | Item | Where |
|---|---|---|
| 1 | Measure first: Ask's steps on the hub, and the server device's memory and start time on the 50,000-entry demo | Server + core |
| 2 | [The server device keeps its copy on disk](#4-the-server-devices-copy-on-disk) | Server |
| 3 | [Faster Ask](#2-faster-ask): code gathers the entries up front, at most 2 passes | `packages/core` |
| 4 | ["You wrote" apart from "It looks like"](#3-you-wrote-apart-from-it-looks-like) in Ask, on the PC and phone | Core + both apps |
| 5 | The same two parts in the daily brief and the weekly review | Core + both apps |
| 6 | [Making a new recovery key](#1-making-a-new-recovery-key) on the hub: ADR-0037, the sealed copies, settling | Sync + server |
| 7 | Making a new recovery key on the PC (Your data, **Remove**), and picking it up on the PC and phone | Both apps |
| 8 | Accessibility, the user guide read through, a security review of the release | All |
| 9 | Test build and release | All |

Ask, the brief and the server device share the hub's code, so they go first and are measured together. The recovery key work stands alone and can move if the Ask days run long.

## 1. Making a new recovery key

**Decided (2026-12-11):**
- **Only on a paired PC**, as with pairing codes. **Settings → Your data → Make a new recovery key…** explains what happens and asks Windows Hello or the app lock first, as **Show recovery key** does.
- **Remove** on the Devices list also asks: *Was it lost or stolen? Also make a new recovery key.* Nothing is chosen for you (a replaced phone isn't lost). It is the same action as the button.
- The PC that makes it **shows the new key full screen once**, with **Copy**, **Save as a file** and *I've saved it*, exactly as the first key was shown ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)).
- **The other devices get it sealed through the hub.** The PC seals the new key to each paired device's own public key (the X25519 key each device gave the hub when it paired, [ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)) and leaves the copies on the hub. Each device picks up its copy at its next sync. The hub can't open them, because it doesn't hold any device's private key. A removed device gets nothing.
- **Old backups keep the old key.** Every device keeps the old key in `recovery:older` only to open backups made before the change, as a device that took the hub's key already does. New backups, new exports and the hub's new snapshots use the new key at once. Older backups are pruned on the normal schedule (7 kept), so the old key soon opens nothing still in use. Exports saved earlier stay locked with the old key; the screen says so.

**How it works** (ADR-0037 is written on Day 6):
1. The PC makes a new age post-quantum identity, as the first key was made.
2. It reads the hub's device list (signed in, as the Devices list does), and seals the new key for every device that isn't removed and isn't the server's own: an ephemeral X25519 key, the shared secret with the device's public key, HKDF-SHA-256 bound to the server ID, the device ID and the new public half, then XChaCha20-Poly1305. It is the same construction as the pairing transfer (`protocol/recovery-transfer.ts`), in a new `protocol/recovery-copy.ts` with known-answer tests.
3. `POST /v2/recovery-key` sends the new public half and the copies. The hub accepts it only from a paired PC that isn't removed, and only if it carries a copy for every device it would expect one for, so no device is left out by a race with pairing. **In one transaction** it replaces `server_meta.recovery_recipient`, stores the copies (a new server-only table, `recovery_key_copies`: device ID, sealed copy, recipient, created at; pg migration only, like `devices`), and voids unused pairing codes, whose sealed transfer still carries the old key.
4. Each device, when it settles with the hub (`settleRecoveryKey`, at each start and after sync), sees a hub key it doesn't hold. **Before asking for it** (today's *enter key*), it fetches its copy, opens it with its own key, checks that the public half matches the hub's, saves it as `recovery:key`, and moves the old one into `recovery:older`. The hub deletes a copy once its device confirms it. Without a copy, *enter key* stays as today.
5. Every PC, on taking a new key, **re-encrypts its database key copy** (`avchetan.db.key.age`) to the new key: it writes the new file, opens it, and only then replaces the old one.
6. The PC that made the key takes it the same way at once, without waiting for a sync.

**Built on the hub and in `packages/sync` (2026-12-17),** as above, with one addition: the PC that makes the key also gets a copy sealed to itself, so if the hub took the key but its answer was lost, the PC takes its own copy at the next start. Details in [ADR-0037](../decisions/0037-making-a-new-recovery-key.md#how-it-is-built-day-6-2026-12-17).

**The screens (2026-12-18):** as decided above. Devices check the hub's key after syncing too, not only at start: a running PC at most every 10 minutes, the phone after every sync while its home tab is open. The database key copy is opened and checked before it replaces the old one.

**Without a hub:** a Standalone PC makes the new key and re-encrypts its own backups' future copies and its database key copy. Nothing is sealed. A Standalone phone can't make a new key (PC only); the guide says so.

**A device offline for weeks** picks up its copy when it next syncs. Until then its backups use the old key, which every device still holds, so nothing is lost. The copy waits on the hub until the device takes it or is removed.

**Not covered**, and said so in the guide: a lost device's old key still opens backups made before the change, wherever those files are (a shared backup folder, an export on a USB drive). It can't open anything made after.

## 2. Faster Ask

**Decided (2026-12-11):** code gathers the likely entries before the model answers, and the model answers in the first pass or makes at most one more lookup (**`MAX_STEPS` from 6 to 2**). One path for every provider, so it is written and tested once.

- **What code gathers** (a new `analysis/gather.ts`): the totals it already works out for the question's period and number (`question-facts.ts`); the entries a search finds (by meaning on the hub, by words on a device); and the entries of the recent days (today and yesterday, and the period's days when the question names a period). Duplicates go; entries are cited with the same numbers the tools use, so the model's `[1]` links still work.
- **A budget:** the gathered entries are capped by count and by length, so a small model's prompt stays short. Day 1's measurements set the numbers.
- **The tools stay** for the second pass, so a question code doesn't foresee (a streak, a person's promises) can still look once more. The last pass is told to answer, as today.
- **Private entries** go into the prompt only for a model on this PC, as the tools already check (`includePrivate: adapter.local`).
- **Measured** (Day 1, before and after): each step's duration and the prompt's token count on the hub with Ollama on the CPU, for a fixed set of made-up questions over the 50,000-entry demo. Durations and counts only, never content. The numbers go in the pull request and in [retrieval](../architecture/retrieval.md#ask-mode-flow).
- `ask.live.ts` runs the same questions against a real local model before and after, so a shorter answer path doesn't answer worse.
- **Built (2026-12-17),** with three additions the measurements asked for: code also looks up open or overdue tasks, a person the question names and their promises, and lists the category slugs in the prompt (otherwise the model spent its one lookup there); code counts a category the question names and reads "how far" as distance (two answers were worse than before without it); and an answer is capped at 400 tokens. Numbers in the [roadmap](../roadmap.md#v070--faster-and-clearer-answers) (Day 3).

## 3. "You wrote" apart from "It looks like"

**Decided (2026-12-11):** Ask, the daily brief and the weekly review answer in **two labelled parts**:
- **You wrote**: only what entries say, each with its entry link (`[1]`, `[2]`).
- **It looks like**: the model's own reading (a pattern, a guess, advice). Left out when there is none.
- When the entries don't show enough, the answer says so plainly instead of filling the gap.

- A prompt rule (new prompt versions: `analysis.v2`, `daily-brief.v4`, `weekly-review.v2`), with the citations Ask already returns. No schema change.
- The model writes the labels as plain lines (`You wrote:`, `It looks like:`), since answers are plain text. Code finds them and both apps show them as two small headings. An answer without the labels (a model that ignored the rule) is shown as it came, never dropped.
- A totals answer code makes without a model stays as it is: it is all *you wrote*.
- Tests use the mock model and fixtures: the prompts carry the rule, the parser handles labels in any case, missing labels, an empty *It looks like*, and a label inside a sentence. The live eval checks a real local model follows it.
- The labels stay in English, like the rest of the app; the answer itself stays in the question's language.
- **Built in Ask (2026-12-17):** `analysis.v2` and `answerParts`, both apps' headings. The live eval also found overdue tasks listed as `open` (the model then said none were overdue); tool results now say `overdue`. Details and the live eval in the [roadmap](../roadmap.md#v070--faster-and-clearer-answers) (Day 4). The brief and the weekly review follow on Day 5.
- **Decided on Day 5 (2026-12-17),** because the brief and the review are structured answers saved as `notes` lines that sync, not plain text with labels:
  - **Daily brief:** **You wrote** goes over ✓ *Went well* and ! *Needs attention* (unchanged), **It looks like** over the observation, which may now be left out (`daily-brief.v4`).
  - **Weekly review:** the findings are **You wrote** (counted by code from the entries, their numbers checked); `weekly-review.v2` adds one optional **It looks like** sentence across them, kept only with no numbers at all.
  - **No entry links** in either: the brief sits at the top of its day in Days, just above the entries it came from, and each review finding is counted by code rather than quoted, so links would add screens without making them more truthful.
  - `notes` lines carry their labels (`Went well: `, `Needs attention: `, `It looks like: `) so a brief without an observation can't be read as one with it; briefs and reviews saved before v0.7.0 read as before.
- **Built in the brief and the weekly review (2026-12-17):** details and the live eval in the [roadmap](../roadmap.md#v070--faster-and-clearer-answers) (Day 5).

## 4. The server device's copy on disk

**Decided (2026-12-11):** the server device keeps its copy **in a file wherever there is a data folder**, and keeps its sync cursor, so a restart picks up where it stopped.
- **Desktop Home Hub:** a file next to the PGlite data folder, set by the desktop app.
- **Docker (Home Hub and Cloud):** a file on the data volume; both Compose files set it.
- **Hosts whose disk doesn't last** (Render's free tier): no setting, so it stays in memory and pulls at start, as today.
- One optional env var, `SERVER_DEVICE_FILE`, checked by the env schema. Unset means memory.
- The file holds the same synced rows as any device, plain like the hub's PGlite data next to it (SQLCipher isn't available to `node:sqlite`), so the [Home Hub guide](../user-guide/setup-home-hub.md)'s BitLocker advice covers it, and the guide says so. It is never put in a backup: it is rebuilt from the hub.
- It opens with the same client migrations a device runs. A file that won't open or fails its check is moved aside (`.broken`) and the device pulls everything again, with a warning in the log (IDs and counts only).
- **Restoring a hub snapshot** or starting a hub fresh deletes the file, so the device never keeps rows the hub no longer has.
- **Measured** with the 50,000-entry demo before and after: memory after start, time until the device is caught up after a restart. The numbers go in ADR-0021.

## Not in v0.7.0

Extraction accuracy (Phase 3 follow-up), the architecture clean-up, finding the PC over Bluetooth and a hub-only PC ([Q26](../open-questions.md)) stay in [Later](../roadmap.md#later--unscheduled). Encrypting the hub's own data on disk is still not possible (PGlite, `node:sqlite`).
