import { describe, expect, it } from 'vitest';
import { ReplayGuard } from './replay-guard';

const NOW = Date.parse('2026-11-29T10:00:00.000Z');
const WINDOW = 5 * 60_000;
const DEVICE = '0193a6b0-0000-7000-8000-000000000002';
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

describe('ReplayGuard', () => {
  it('admits a fresh request once and refuses it replayed', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    expect(guard.admit(DEVICE, 'r1', at(0), NOW).ok).toBe(true);
    expect(guard.admit(DEVICE, 'r1', at(0), NOW + 60_000)).toEqual({
      ok: false,
      error: 'replayed',
    });
    expect(guard.admit(DEVICE, 'r2', at(0), NOW).ok).toBe(true);
  });

  it('keeps request IDs apart by device', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    expect(guard.admit(DEVICE, 'r1', at(0), NOW).ok).toBe(true);
    expect(guard.admit('another-device', 'r1', at(0), NOW).ok).toBe(true);
  });

  it.each([
    ['too old', -WINDOW - 1],
    ['too far ahead', WINDOW + 1],
  ])('refuses a request sent %s', (_name, offset) => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    expect(guard.admit(DEVICE, 'r1', at(offset), NOW)).toEqual({ ok: false, error: 'stale' });
    expect(guard.size).toBe(0);
  });

  it('admits the edges of the window', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    expect(guard.admit(DEVICE, 'r1', at(-WINDOW), NOW).ok).toBe(true);
    expect(guard.admit(DEVICE, 'r2', at(WINDOW), NOW).ok).toBe(true);
  });

  it('refuses a time it cannot read', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    expect(guard.admit(DEVICE, 'r1', 'yesterday', NOW)).toEqual({ ok: false, error: 'stale' });
  });

  it('a replay after the window is stale, never admitted again', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW });
    guard.admit(DEVICE, 'r1', at(0), NOW);
    expect(guard.admit(DEVICE, 'r1', at(0), NOW + WINDOW + 1)).toEqual({
      ok: false,
      error: 'stale',
    });
  });

  it('forgets IDs once they would be stale, and says busy only when full of live ones', () => {
    const guard = new ReplayGuard({ windowMs: WINDOW, maxEntries: 2 });
    guard.admit(DEVICE, 'r1', at(-WINDOW), NOW);
    guard.admit(DEVICE, 'r2', at(0), NOW);
    // r1 is past its window a moment later, so it makes room.
    expect(guard.admit(DEVICE, 'r3', at(0), NOW + 1).ok).toBe(true);
    expect(guard.size).toBe(2);
    expect(guard.admit(DEVICE, 'r4', at(0), NOW + 1)).toEqual({ ok: false, error: 'busy' });
  });
});
