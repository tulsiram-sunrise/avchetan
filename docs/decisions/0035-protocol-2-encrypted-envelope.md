# 0035 — Protocol 2: every request and reply sealed between the device's key and the hub's

- **Status:** Accepted
- **Date:** 2026-11-29
- **Builds on:** [ADR-0033](0033-hub-proves-itself-before-the-token.md) (the hub proves itself before the token), the [v0.6.0 security spec](../product/security-v0.6.0.md#1-encrypted-hub-traffic) (decided 2026-11-27: body encryption with keys from the pairing QR, used everywhere, a hard switch). Replaces the shared sync token for sync, Ask, the brief, commands and search.

## Context
Protocol 1 sends a home hub's traffic in plain HTTP with one sync token shared by every device. Anyone on the Wi-Fi can read entries and the token; ADR-0033 stopped a hub impostor from collecting the token but not an attacker who relays to the real hub. Any token holder can also write rows as any device, and shutting out one lost phone means pairing every device again.

The fix has to run unchanged in Node (the server), the PC's webview and Hermes on the phone, which has no WebCrypto beyond `getRandomValues`, and it has to work on a home network with no certificates. The spec ruled out a handshake of our own: if the plain static-key scheme isn't enough, use a documented pattern.

## Decision

**Keys.** The hub has one X25519 key pair; each device makes its own on the device. Public keys travel as 32 bytes of unpadded base64url (43 characters). The hub's public key reaches the device in the pairing QR; the device's public key reaches the hub when it pairs (Day 4) and is kept in the hub's `devices` table. Private keys are kept only in the platform's secret store: the device's in Windows Credential Manager or `expo-secure-store`; the desktop hub's in Credential Manager, handed to the hub process when it starts; Docker and Cloud read `HUB_SECRET_KEY` from the environment, made by the setup guide. Never in a database, a settings file or a log.

**Session keys.** Both ends compute the X25519 shared secret of their own private key and the other's public key, and derive two 32-byte keys with HKDF-SHA-256: salt `avchetan/2`, info the fields `avchetan/2 session`, server ID, device ID, hub public key, device public key; the first 32 bytes seal requests, the next 32 seal replies. A key that gives an all-zero secret (a low-order point) is refused. The hub caches a device's session keys and drops them when the device is removed.

**Fields** are encoded as a 4-byte big-endian length followed by the UTF-8 bytes, so no two different lists of fields encode the same.

**Requests.** Every signed-in call is `POST /v2/<route>` with `Content-Type: application/octet-stream`; parameters that are in the query string today (a search, a pull's cursor) move into the sealed body, so the URL shows only the route. Headers: `X-Avchetan-Protocol: 2`, `X-Avchetan-Device`, `X-Avchetan-Sent-At` (UTC instant from `clock.now()`), `X-Request-Id` (a new UUID for each request). Body: version byte `2`, a random 24-byte nonce, then the JSON body sealed with XChaCha20-Poly1305 under the request key. The associated data is the fields `avchetan/2 request`, device ID, sent-at, request ID, method and path, so a changed header fails like a changed byte.

**The hub's order.** Find the device (an unknown or removed device is refused) → open the body → only then check freshness and replay (`ReplayGuard`): sent-at within 5 minutes of the hub's clock (`MAX_CLOCK_SKEW_MS`, as for pushed rows) and a request ID this device hasn't used inside that window. Request IDs are kept only until their request would be stale, so only authentic requests take a place and memory follows the request rate (up to 100,000 entries; beyond that the hub answers `503` with `Retry-After` and the device waits). An unknown or removed device, a body that doesn't open, a stale time and a replay all answer the same `401 unauthorized`, so the answer can't be used to probe keys; the reason is logged as a code with the device ID, never the body.

**Replies.** Each reply frame is the version byte, a flags byte (`1` = final), a random nonce and the reply sealed under the reply key, with associated data `avchetan/2 reply`, the request ID, and the frame's 4-byte index with the flags. A plain reply is frame 0, final. A stream (Ask's server-sent events) sends one base64url frame per `data:` line, numbered from 0, and the device treats a stream that ends without a final frame as failed. So a reply can't be moved to another request, reordered, cut short or passed off as a request. Refusals made before a session exists (`401`, `426`, `429`, `413`) are plain JSON that carries nothing private; the device never accepts an unsealed success.

**Health.** `GET /v2/health?challenge=<key>` stays open without signing in, so a device can still find its hub on several addresses ([ADR-0033](0033-hub-proves-itself-before-the-token.md)'s parallel search is unchanged). The challenge is a fresh X25519 public key from the device; the hub answers with `proof` = HKDF-SHA-256 over the secret that key shares with the hub's key, bound to the server ID, the challenge and the hub's public key. The device checks it against the hub key from its QR and sends nothing to an address that fails. Pairing checks the same proof before the device sends its own public key.

**Code.** `packages/sync/src/protocol/` (`envelope.ts`, `hub-key-proof.ts`, `replay-guard.ts`, `base64url.ts`), shared by the server and both apps, built only on `@noble/curves` (X25519), `@noble/ciphers` (XChaCha20-Poly1305) and `@noble/hashes` (HKDF-SHA-256): audited, MIT, pure JS. Days 4–6 put it on the wire.

## What it doesn't do
- **No forward secrecy.** The keys are static, so someone who records traffic and later steals a private key can read what they recorded. We accept it: the hub's private key sits on the machine that holds every entry in the clear anyway (PGlite can't be encrypted; the guide recommends BitLocker), and a device's private key sits next to that device's own full copy of the entries. Either theft already gives the data; forward secrecy would only protect entries deleted before the theft.
- **A hub that restarts forgets request IDs.** A request recorded in the 5 minutes before a restart could be replayed once after it. Pushes are last-write-wins by `updated_at`, so a replayed push changes nothing newer; pulls and reads only return data to the holder of the device's key.
- **What stays visible on the network:** the route, the device ID (a random UUID), sizes and timing. Not the content, the search words or any key.

## Alternatives considered
- **HTTPS with a pinned self-signed certificate.** Decided against on 2026-11-27: certificates to make and renew on every hub, and native code on the phone to pin them.
- **Noise `IK`.** The documented pattern for "the initiator knows the responder's static key", with forward secrecy. It needs a handshake and per-connection state, which over plain HTTP request/reply means an extra round trip or a session store on the hub, and there is no audited JS implementation that runs on Hermes without WebCrypto. Its gain is forward secrecy, which buys little here (above).
- **HPKE (RFC 9180) in auth mode.** The closest standard: a fresh sender key per request, X25519, HKDF-SHA-256, ChaCha20-Poly1305. The JS implementations use WebCrypto, which Hermes lacks, so we would be assembling HPKE from noble ourselves, more code and more ways to get it wrong for little gain. Worth revisiting if an audited WebCrypto-free HPKE appears.
- **libsodium's `crypto_box`.** Our construction has the same shape (static X25519 keys, an AEAD with a random 24-byte nonce), with HKDF in place of HSalsa20 and associated data for the headers, which `crypto_box` doesn't take. It would add a native or WASM library to every platform.
- **Keep the token, add encryption.** A token that every device shares can't be revoked for one device and lets any holder write as any device; per-device keys fix both.

## Consequences
- Two small dependencies in `@avchetan/sync`: `@noble/curves` and `@noble/ciphers` 2.4.0 (MIT, same author and audits as `@noble/hashes`).
- Known-answer vectors in `envelope.test.ts` start from RFC 7748's X25519 test keys and fix the session keys and a sealed request and reply byte for byte, so any later implementation (a Rust one, say) can be checked against them. Tests also cover every changed byte and header, another device's key, a key for another server, a reply passed off as a request, frames moved or flagged final, low-order keys, the replay window and its edges, and a run with `crypto.subtle` removed, as on Hermes.
- Protocol 2 is a hard switch ([spec §3](../product/security-v0.6.0.md#3-switching-over)): the hub answers `/v1` with `426` from Day 5, and Days 3–8 are only released together in v0.6.0.
- The [sync protocol](../architecture/sync-protocol.md#protocol-2-v060) is updated as the routes move to `/v2` (Days 5–8).
