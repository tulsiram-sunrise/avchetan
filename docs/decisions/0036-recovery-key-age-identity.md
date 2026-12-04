# 0036 — The recovery key is an age X25519 identity, carried to new devices sealed through pairing

- **Status:** Accepted
- **Date:** 2026-12-04
- **Builds on:** [ADR-0035](0035-protocol-2-encrypted-envelope.md) (protocol 2), the [v0.6.0 security spec](../product/security-v0.6.0.md#8-the-recovery-key) (decided 2026-11-27: one random recovery key for all devices, shown once, kept in the keychain, the hub keeps only the public half, new devices get it through pairing). Used by encrypted backups (Day 11), encrypted exports (Day 13) and the PC's encrypted database (Day 14).

## Context
From v0.6.0, backups, exports and the PC's database are encrypted. Something has to open them when the device that made them is gone: a new phone, a reinstalled Windows, a backup folder on another PC. That is the recovery key. It must:
- open a backup without Avchetan, so a person is never locked out by the app itself;
- be one key for all of a person's devices, so a backup from the phone opens on the PC;
- let a hub (or a Cloud server) encrypt its own backups without holding anything that decrypts them;
- reach a new device without the hub ever seeing it;
- run the same in Node, the PC's webview and Hermes on the phone, which has no `crypto.subtle`.

## Decision

**Format: an age X25519 identity** ([age v1](https://age-encryption.org/v1)). The recovery key is the standard `AGE-SECRET-KEY-1…` string (32 random bytes, bech32 with a checksum, 74 characters); its public half is the age recipient `age1…`. Backups are age files encrypted to that recipient, so `age -d -i recovery-key.txt backup.age` opens one with the free `age` tool. Decided on 2026-12-04 over a BitLocker-style key of 48 digits, which would need a converter before `age` could use it.
- **On screen** it is `AGE-SECRET-KEY-1` and then twelve groups of five characters. Typed or pasted, it is read with or without spaces, in any case, with or without its start; comment lines are skipped, so the saved file can be pasted whole. The checksum catches a mistyped character (`recovery_key_invalid`).
- **Save as a file** writes an age identity file: comment lines (what it is, the date, the public key), then the key.
- **Code:** `packages/sync/src/recovery/recovery-key.ts`, written with `@noble/curves` (X25519) and `@scure/base` (bech32), both MIT, already the libraries `age-encryption` itself uses. Not the `age-encryption` package (BSD-3-Clause), because its X25519 tries WebCrypto first and only falls back on a `ReferenceError`; on Hermes `crypto.subtle` is `undefined`, which throws a `TypeError` instead. Tests check against `age-encryption` that both give the same recipient (including age's own test identity) and that a file `age-encryption` encrypts to our recipient opens with our key. Day 11 deals with the same problem for the files themselves.
- **Not post-quantum.** age's hybrid ML-KEM identities (`AGE-SECRET-KEY-PQ-1…`) need age 1.3 or later and are much longer to show and type; a plain X25519 key opens with every `age` and `rage` release. A later key change can add a hybrid key, since devices keep their older keys (below).

**Who makes it.** One key for all devices; the first device makes it:
- the PC that runs the hub, when it pairs with its own hub;
- a PC that pairs first with a Cloud or Docker server by its setup secret;
- a Standalone PC or phone, at the end of the setup wizard or at the first start after the update.

A device waiting to pair with a hub (a phone in Connect mode) doesn't make one: it would be a key nobody else uses. The device that made the key shows it full screen once, with **Copy**, **Save as a file** and **I've saved it**, and the app goes on only after *I've saved it* (decided 2026-12-04). Until then the key is shown again at every start.

**Where it is kept.** In the platform's secret store as `recovery:key` (Windows Credential Manager on the PC, Android's keystore through `expo-secure-store`), never in the database or a settings file. The PC's webview may read it, because it shows it again; the Rust side needs it too from Day 11. **Show recovery key** in Settings → Your data asks Windows Hello (the phone's fingerprint, face or PIN) whenever the device has it set up, even with the app lock off; a device without any lock shows it after a plain button and a line suggesting one (decided 2026-12-04).

**The hub keeps only the public half** (`server_meta.recovery_recipient`, migration `0015_recovery_key`). `POST /v2/recovery-recipient` sets it if none is set and always answers the hub's value, so the first device to bring a key wins and any other learns which key to ask for. `POST /v2/pairing` reports it, and so does the answer to `POST /v2/pair`.

**How a new device gets it (spec §4).** The PC that makes a pairing code also makes a one-time 32-byte **transfer key**. It seals the recovery key's 32 bytes with XChaCha20-Poly1305 under HKDF-SHA-256(transfer key, info `avchetan/2 recovery transfer` + the server ID), with that label and the server ID as associated data, and sends the sealed copy with `POST /v2/pairing-codes`. The hub keeps it beside the code's hash (`pairing_codes.sealed_recovery_key`) and hands it out once, in the answer to the `/v2/pair` that uses the code, clearing it in the same transaction. The transfer key travels only after `#` in the QR and the copied text (`avchetan://pair?v=2&…#<transfer key>`), so the hub, which never sees it, can't open the copy, and a code made without a key still pairs. A damaged or missing transfer key only means the key is typed in afterwards.

**Settling with the hub** (`settleRecoveryKey`), after every pairing and at each start of a paired device:
- the hub has a key and pairing carried it: the device keeps it, already saved;
- the hub has a key this device holds: nothing to do;
- the hub has a key this device doesn't hold (a PC that paired by setup secret, a code without a transfer key, a device that came second): the device asks for it (**enter key**) and accepts only a key whose public half is the hub's (`recovery_key_wrong`);
- the hub has none: the device's key (made now if it has none, then shown once) becomes the hub's.

A device that takes another key keeps its earlier ones (`recovery:older`), so backups it made before still open; restoring tries every key it holds.

## Consequences
- Anyone who has the recovery key can open every backup and export. It is shown once and kept out of every log, the database and the clipboard history (the PC copies it, and pairing codes that carry a transfer key, as private: excluded from Windows' clipboard history and cloud clipboard).
- Losing every device *and* the key loses the encrypted backups. The screens say so in one line, and the [backup and restore](../user-guide/backup-and-restore.md) guide says where to keep it.
- There is no way to change the key in v0.6.0. A leaked key means a new key on every device and encrypting the backups again: left for later, since nothing in this design stops it (older keys are kept, the hub's value can be replaced by a new route).
- A hub restored from a snapshot keeps the recipient it had, which is the same key.
