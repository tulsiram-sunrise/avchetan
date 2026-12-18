# 0037 — A new recovery key reaches every device sealed to its own key

- **Status:** Accepted (planned 2026-12-11; built on Day 6 of [v0.7.0](../roadmap.md#v070--faster-and-clearer-answers), 2026-12-17)
- **Date:** 2026-12-11
- **Builds on:** [ADR-0035](0035-protocol-2-encrypted-envelope.md) (each device's X25519 key on the hub), [ADR-0036](0036-recovery-key-age-identity.md) (the recovery key, its transfer through pairing, settling with the hub)

## Context
v0.6.0 gives all of a person's devices one recovery key ([ADR-0036](0036-recovery-key-age-identity.md)). **Remove** stops a lost device's sync key, but the device still holds the recovery key, and nothing could replace it. The v0.6.0 security review (2026-12-06) left this for v0.7.0, with the guide's [If a device was lost or stolen](../user-guide/pair-your-phone.md#if-a-device-was-lost-or-stolen) as the stopgap.

A new key has to reach every remaining device without the hub ever seeing it, and without the person typing a 77-character key on each device.

## Decision
Decided with the user on 2026-12-11 ([R30](../open-questions.md#resolved), spec [§1](../product/answers-v0.7.0.md#1-making-a-new-recovery-key)):
- **Only a paired PC makes a new key**: from **Settings → Your data**, or from **Remove** on the Devices list (*Was it lost or stolen?*). It is shown once on that PC, as the first key was.
- **Sealed to each device's own key.** The PC seals the new key for every paired device that isn't removed, to the X25519 public key the device gave the hub when it paired: an ephemeral X25519 key, HKDF-SHA-256 bound to the server ID, the device ID and the new public half, XChaCha20-Poly1305 (`packages/sync/src/protocol/recovery-copy.ts`, built like `recovery-transfer.ts`). The hub stores the copies (`recovery_key_copies`, server-only) and can't open them.
- **One transaction on the hub**: the new public half replaces `server_meta.recovery_recipient`, the copies are stored, unused pairing codes are voided. The hub refuses the change unless there is exactly one copy for each device it expects one for.
- **Settling takes the copy before asking.** A device whose hub has a key it doesn't hold fetches its copy, checks the public half against the hub's, keeps the new key as `recovery:key` and the old one in `recovery:older`. Only without a copy does it ask for the key, as in v0.6.0.
- **Old backups keep the old key** and age out with normal pruning; every new backup, export, hub snapshot and PC database key copy uses the new key at once.

## Alternatives considered
- **Typing the new key on each device.** No new crypto, but tedious with several devices and easy to get wrong.
- **Pairing every device again**, so each gets the key through pairing as a new device does. Reuses existing code, but makes the person redo every device after any loss.
- **Sealing to each device's sync session key** (the HKDF keys both ends share). The hub holds those keys, so it could open the copies. Rejected: the hub must never see the recovery key.
- **Re-encrypting old backups, or deleting them, and forgetting the old key.** Re-encrypting is the most work and risk, and a Docker or Cloud hub can't do it (it holds no key); deleting loses restore points. Old backups age out within the normal count of 7.

## Consequences
- A lost device's old key still opens backups and exports made before the change, wherever those files are. It opens nothing made after. The guide says both.
- A device offline for a long time keeps backing up with the old key until it syncs; every other device still holds that key, so nothing is lost.
- A Standalone phone can't make a new key; a Standalone PC can, with nothing to seal.
- The hub chooses which public keys the PC seals to (it answers `/v2/recovery-key/devices`). A hub that lied could add a key of its own and get a copy it can open. This is the same trust a device already gives the hub when it pairs (the hub hands out the sealed transfer key and the device list), and the hub's data is in reach of whoever runs it anyway; what this ADR rules out is a hub that only stores the copies seeing the key.
- **A hub can't make a key of its own** (found in the v0.7.0 security review, 2026-12-18). A device's public key is no secret, so without more a hub could seal a key it made to every device and set it as the hub's key, and each device would quietly adopt a key the hub knows; before v0.7.0 a changed hub key made devices ask for it. So every copy carries a **proof** made from the *old* recovery key, which every device holds and the hub never does; a device opens a copy only if the proof matches the key it holds, and otherwise asks for the key as before. A PC that doesn't hold the current key can't make a new one (`recovery_key_not_held`). A device that missed one new key while a second was made also asks: its copy proves a key it never held.
- A copy the device couldn't confirm (`/copy/taken` failed) stays on the hub, sealed to that device, until the next new key, a removal or pairing again. It is harmless: only that device opens it.

## How it is built (Day 6, 2026-12-17)

**The copy** (`packages/sync/src/protocol/recovery-copy.ts`), 137 bytes, base64url (183 characters):

| Bytes | Field |
|---|---|
| 1 | version, `1` |
| 32 | ephemeral X25519 public key |
| 24 | XChaCha20 nonce |
| 48 | the recovery key's 32 bytes (the age identity's seed) sealed with XChaCha20-Poly1305, with its 16-byte tag |
| 32 | the proof (added 2026-12-18): HMAC-SHA-256 over the length-prefixed proof label, server ID, device ID, new public half and the 105 bytes before it, keyed by HKDF-SHA-256 of the old key's 32 bytes (salt `avchetan/2 recovery copy proof`, info that label and the server ID) |

The key is HKDF-SHA-256 of the X25519 shared secret (ephemeral key with the device's key): salt `avchetan/2 recovery copy`, info the length-prefixed fields (`encodeFields`) label, server ID, device ID, the new public half (`age1pq1…`), the ephemeral public key and the device's public key. The associated data is the version and the ephemeral key. So a copy opens only with that device's key, for that hub, as that public half; a low-order device key is refused. `recovery-copy.test.ts` pins a known answer (fixed device key `0xa0…0xbf`, ephemeral key `1…32`, nonce `33…56`, key bytes `0…31`, old key bytes `64…95`) so the layout can't change by accident; the proof was also checked against Node's own HMAC and HKDF.

**The hub** (`apps/server/src/recovery-key.ts`; table `recovery_key_copies`, pg migration `0016_recovery_key_copies`):
- `POST /v2/recovery-key/devices`: from a paired PC (`recovery_key_not_allowed` otherwise), every device with a public key, not removed and not the server's own, **the asking PC included**.
- `POST /v2/recovery-key` `{ recipient, copies }`: locks the `server_meta` row (`FOR UPDATE`; pairing takes the same lock, so no device pairs between the check and the change), checks the copies name exactly the listed devices once each (`recovery_key_devices_changed`, 409), then sets the public half, replaces every copy and deletes the unused pairing codes.
- `POST /v2/recovery-key/copy`: the hub's public half and this device's copy, only if the copy is for that public half.
- `POST /v2/recovery-key/copy/taken` `{ recipient }`: deletes the device's copy for that public half.
- Removing a device deletes its copy; pairing again **with another key** deletes it (it was sealed to the old key), while pairing again with the same key keeps it, because the PC that runs the hub pairs with it at every start.

**The devices** (`packages/sync`): `settleRecoveryKey` takes the copy first when the hub's public half isn't the key the device holds (`takeCopy`, `copyTaken`); it checks the opened key's public half against the hub's, keeps it as `recovery:key` and moves the old one into `recovery:older`. Any failure (no copy, a copy for another key, an unreachable hub or a hub from before v0.7.0) leaves the device asking for the key, as in v0.6.0. `makeNewRecoveryKey` lists the devices, seals, sends, and tries once more with a fresh list if a device paired or was removed meanwhile; then it keeps the key to show once and confirms its own copy.

**Decided while building it:**
- **The PC that makes the key gets a copy too.** If it stops, or the hub's answer is lost, after the hub took the new key but before the PC kept it, the PC takes its own copy at its next start instead of asking for a key nobody was shown. That is the spec's "the PC that made the key takes it the same way".
- A copy for an older public half is never handed out, so two keys made one after the other can't leave a device holding the first.

**Added on Day 7 (2026-12-18):** a device takes its copy at start and also after syncing (the PC at most every 10 minutes, `followRecoveryKey`), so a PC that runs for weeks needn't restart. A PC on its own makes a key with nothing to seal (`keepNewRecoveryKey(deps, key, null)`). Every PC writes its database key copy to the new key, opens the new file to check it, then replaces the old one.
