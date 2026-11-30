import { err, ok, type Result } from '@avchetan/shared';
import type { EnvelopeFailure } from './envelope';

/**
 * The hub's check that a request it has opened is fresh and new (ADR-0035): sent within
 * `windowMs` of the hub's clock, and a request ID this device hasn't used inside that window.
 * IDs are kept only until their request would be stale anyway, so memory stays bounded by the
 * request rate. In memory only: a hub that restarts forgets them, which ADR-0035 accepts.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly windowMs: number;
  private readonly maxEntries: number;

  constructor(options: { windowMs: number; maxEntries?: number }) {
    this.windowMs = options.windowMs;
    this.maxEntries = options.maxEntries ?? 100_000;
  }

  /** Call only after `openRequest` succeeded, so a forged request can't take a place. */
  admit(
    deviceId: string,
    requestId: string,
    sentAt: string,
    nowMs: number,
  ): Result<void, EnvelopeFailure> {
    const sentMs = Date.parse(sentAt);
    if (!Number.isFinite(sentMs) || Math.abs(nowMs - sentMs) > this.windowMs) return err('stale');
    const key = `${deviceId}|${requestId}`;
    const keptUntil = this.seen.get(key);
    if (keptUntil !== undefined && keptUntil >= nowMs) return err('replayed');
    if (this.seen.size >= this.maxEntries) this.prune(nowMs);
    if (this.seen.size >= this.maxEntries) return err('busy');
    this.seen.set(key, sentMs + this.windowMs);
    return ok(undefined);
  }

  get size(): number {
    return this.seen.size;
  }

  /** Drops IDs whose requests would be refused as stale now. */
  prune(nowMs: number): void {
    for (const [key, keptUntil] of this.seen) {
      if (keptUntil < nowMs) this.seen.delete(key);
    }
  }
}
