# Pattern: Processing lease

**Use when:** a background worker processes a synced row that another worker (another device, or the hub organizing entries a device left waiting) could also pick up.

**Why:** avoids wasted LLM calls and racing writes. Deterministic IDs make duplicates harmless; leases make them rare.

## Shape

Fields on the row: `processing_lease_owner`, `processing_lease_until`, `processing_attempts`, `next_attempt_at`.

Every organizer is a client store running the same pending processor (`packages/core/src/extraction/pending-processor.ts`): the PC, the phone, and the hub's own server device ([ADR-0021](../decisions/0021-server-organizes-as-a-device.md)). It finds the next claimable entry, takes the lease in one short write, calls the model with no transaction open, and writes the result (or the failure) in a new one:

```ts
const [next] = await findClaimable({ now, maxAttempts: MAX_ATTEMPTS, limit: 1, includePrivate });
if (!next) return 'idle';
// rawLogs.claim sets processingLeaseOwner = this device, processingLeaseUntil, attempts + 1
await store.write((tx) => store.repos.rawLogs.claim(tx, next, later(LEASE_MS)));
try {
  await extract(next, models, settings);           // applies the result in its own write
} catch (error) {
  await recordFailure(next, error);                // clears the lease; may give the attempt back
}
```

The hub picks its candidates in Postgres (pending, under the attempt cap, out of any lease, from a `delegate` device or older than `FALLBACK_GRACE_MINUTES`), then its device claims through sync like any other: there is no `FOR UPDATE SKIP LOCKED`.

## Rules

- Lease duration > worst-case processing time: 5 minutes (`LEASE_MS`), since a local model on a CPU may take up to three. On completion or failure, clear the lease in the same transaction as the result.
- Leases are synced fields: a device seeing a server lease that hasn't expired leaves the row alone, and vice versa.
- Expired leases are free to claim — crash recovery needs nothing else.
- The *origin device* rule (only process your own captures) is the primary partition; leases handle the edges (server fallback, "retry here").
- At most 3 attempts (`MAX_ATTEMPTS`, `failure-policy.ts`) with backoff via `next_attempt_at`; failures that say nothing about the entry (offline, rate limited) give the attempt back.

## Pitfalls

- Holding a transaction open during the LLM call. Claim → commit → call LLM → new transaction to apply.
- Using wall-clock comparisons across devices for lease expiry — acceptable because leases are coarse (minutes) and clock skew is bounded by the push validation (±5 min); keep lease durations well above that.
