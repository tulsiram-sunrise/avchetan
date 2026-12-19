# @avchetan/sync — sync and hub client

Everything an app needs to talk to its hub or server, with no platform code (the apps pass in `fetch`, the keychain, the network state and a scheduler):

| Part | Files |
|---|---|
| **Sync engine:** pushes the outbox and pulls changes, with retries and the first long download | `engine.ts`, `config.ts`, `status.ts`, `sync-warning.ts` |
| **Finding the hub and pairing:** addresses that answer, the pairing code, pairing again with the old key | `find-server.ts`, `pairing.ts`, `setup-check.ts` |
| **Hub clients:** Ask, the brief, commands and search on the hub, for a device that lets the hub do the AI work | `hub-ask.ts`, `hub-brief.ts`, `hub-command.ts`, `search.ts`, `hub-client.ts` |
| **The recovery key:** making, keeping and settling it with the hub, its sealed copies, encrypted backups | `recovery/` |
| **The wire protocol** (`@avchetan/sync/protocol`): Zod schemas and the encrypted envelope, shared with the server | `protocol/` |

It sits beside `@avchetan/core` above `@avchetan/db` (see [the architecture overview](../../../docs/architecture/overview.md)) and never imports from the apps. The protocol is described in [sync protocol](../../../docs/architecture/sync-protocol.md), the keys in [ADR-0035](../../../docs/decisions/0035-protocol-2-encrypted-envelope.md), [ADR-0036](../../../docs/decisions/0036-recovery-key-age-identity.md) and [ADR-0037](../../../docs/decisions/0037-making-a-new-recovery-key.md).

Tests: `pnpm --filter @avchetan/sync test` (in `avchetan-code/`). `testing.ts` has a fake hub for them.
