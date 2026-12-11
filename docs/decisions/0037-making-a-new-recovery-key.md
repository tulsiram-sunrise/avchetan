# 0037 — A new recovery key reaches every device sealed to its own key

- **Status:** Proposed (planned 2026-12-11; finished on Day 6 of [v0.7.0](../roadmap.md#v070--faster-and-clearer-answers), when it is built)
- **Date:** 2026-12-11
- **Builds on:** [ADR-0035](0035-protocol-2-encrypted-envelope.md) (each device's X25519 key on the hub), [ADR-0036](0036-recovery-key-age-identity.md) (the recovery key, its transfer through pairing, settling with the hub)

## Context
v0.6.0 gives all of a person's devices one recovery key ([ADR-0036](0036-recovery-key-age-identity.md)). **Remove** stops a lost device's sync key, but the device still holds the recovery key, and nothing could replace it. The v0.6.0 security review (2026-12-06) left this for v0.7.0, with the guide's [If a device was lost or stolen](../user-guide/pair-your-phone.md#if-a-device-was-lost-or-stolen) as the stopgap.

A new key has to reach every remaining device without the hub ever seeing it, and without the person typing a 77-character key on each device.

## Decision
Decided with the user on 2026-12-11 ([R30](../open-questions.md#resolved), spec [§1](../product/answers-v0.7.0.md#1-making-a-new-recovery-key)):
- **Only a paired PC makes a new key**: from **Settings → Your data**, or from **Remove** on the Devices list (*Was it lost or stolen?*). It is shown once on that PC, as the first key was.
- **Sealed to each device's own key.** The PC seals the new key for every paired device that isn't removed, to the X25519 public key the device gave the hub when it paired: an ephemeral X25519 key, HKDF-SHA-256 bound to the server ID, the device ID and the new public half, XChaCha20-Poly1305 (`packages/sync/src/protocol/recovery-copy.ts`, built like `recovery-transfer.ts`). The hub stores the copies (`recovery_key_copies`, server-only) and can't open them.
- **One transaction on the hub**: the new public half replaces `server_meta.recovery_recipient`, the copies are stored, unused pairing codes are voided. The hub refuses the change if a device it expects a copy for has none.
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
- To be filled in on Day 6: the copy's byte layout and known-answer vectors, the endpoint names, and what the security review changes.
