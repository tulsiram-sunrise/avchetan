import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_FOCUS_OPTIONS, type FoundFocusBlock, findFocusBlocks } from './focus';
import { bucketsFrom, localHourOf, splitIntoHours } from './hours';
import type { PreparedSession } from './sessions';

// Property tests for screen time's hours and focus blocks (v0.8.0 Day 4).

const ZONES = [
  'UTC',
  'Asia/Kolkata',
  'America/New_York',
  'Europe/London',
  'Australia/Lord_Howe',
  'Asia/Kathmandu',
  'Pacific/Chatham',
];
const zone = fc.constantFrom(...ZONES);
// 300 runs each, every piece checked through Intl: under a full parallel test run this can take
// longer than the default 5 s (it timed out on 2026-12-21).
vi.setConfig({ testTimeout: 60_000 });
/** Any time from 2024 to the end of 2028, daylight-saving changes included. */
const instant = fc.integer({
  min: Date.parse('2024-01-01T00:00:00.000Z'),
  max: Date.parse('2028-12-31T00:00:00.000Z'),
});
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** A day's worth of sessions, oldest first, with gaps and switches like a real one. */
const day: fc.Arbitrary<PreparedSession[]> = fc
  .tuple(
    instant,
    fc.array(
      fc.record({
        gapMs: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 6 * MINUTE })),
        lengthMs: fc.oneof(
          fc.integer({ min: SECOND, max: 20 * SECOND }),
          fc.integer({ min: SECOND, max: 40 * MINUTE }),
        ),
        app: fc.constantFrom('Code.exe', 'chrome.exe', 'Slack.exe', 'WINWORD.EXE'),
        project: fc.constantFrom(null, 'p1', 'p2'),
        continues: fc.boolean(),
        watching: fc.boolean(),
      }),
      { maxLength: 60 },
    ),
  )
  .map(([start, specs]) => {
    let at = start;
    const sessions: PreparedSession[] = [];
    for (const spec of specs) {
      at += spec.gapMs;
      const previous = sessions.at(-1);
      // Only the same app, straight after, can continue.
      const continues =
        spec.continues && spec.gapMs === 0 && previous !== undefined && previous.app === spec.app;
      sessions.push({
        seq: sessions.length,
        startMs: at,
        endMs: at + spec.lengthMs,
        app: spec.app,
        appName: spec.app,
        projectId: spec.project,
        contextName: null,
        tagPaths: [],
        watching: spec.watching,
        continues,
      });
      at += spec.lengthMs;
    }
    return sessions;
  });

describe('splitIntoHours (property)', () => {
  it('covers the stretch exactly, each piece inside one local hour', () => {
    fc.assert(
      fc.property(zone, instant, fc.integer({ min: 1, max: 30 * 60 * MINUTE }), (tz, start, ms) => {
        const pieces = splitIntoHours(start, start + ms, tz);
        expect(pieces[0]?.startMs).toBe(start);
        expect(pieces.at(-1)?.endMs).toBe(start + ms);
        pieces.forEach((piece, index) => {
          expect(piece.endMs).toBeGreaterThan(piece.startMs);
          if (index > 0) expect(piece.startMs).toBe(pieces[index - 1]?.endMs);
          expect(piece.hour).toBeGreaterThanOrEqual(0);
          expect(piece.hour).toBeLessThanOrEqual(23);
          const first = localHourOf(piece.startMs, tz);
          const last = localHourOf(piece.endMs - 1, tz);
          expect([first.date, first.hour]).toEqual([piece.date, piece.hour]);
          expect([last.date, last.hour]).toEqual([piece.date, piece.hour]);
          // At most two hours of clock time, when the clocks go back.
          expect(piece.endMs - piece.startMs).toBeLessThanOrEqual(2 * 60 * MINUTE);
        });
      }),
      { numRuns: 300 },
    );
  });
});

describe('bucketsFrom (property)', () => {
  it('keeps every second, within rounding, and no bucket is longer than it can be', () => {
    fc.assert(
      fc.property(day, zone, (sessions, tz) => {
        const buckets = bucketsFrom(sessions, tz);
        const totalMs = sessions.reduce((sum, s) => sum + s.endMs - s.startMs, 0);
        const totalSec = buckets.reduce((sum, b) => sum + b.activeSec, 0);
        expect(Math.abs(totalSec - totalMs / 1000)).toBeLessThanOrEqual(buckets.length * 0.5 + 1);
        const visits = sessions.filter((s) => !s.continues).length;
        expect(buckets.reduce((sum, b) => sum + b.switchCount, 0)).toBeLessThanOrEqual(visits);
        for (const bucket of buckets) {
          expect(bucket.maxStreakSec).toBeLessThanOrEqual(bucket.activeSec);
          expect(bucket.activeSec).toBeLessThanOrEqual(7_200);
          expect(Number.isInteger(bucket.activeSec)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});

function byStart(...lists: FoundFocusBlock[][]): FoundFocusBlock[] {
  const merged = new Map<number, FoundFocusBlock>();
  for (const block of lists.flat()) merged.set(block.startMs, block);
  return [...merged.values()].sort((a, b) => a.startMs - b.startMs);
}

describe('findFocusBlocks (property)', () => {
  it('finds the same blocks whether a day comes in one write or several', () => {
    fc.assert(
      fc.property(day, fc.array(fc.nat(), { maxLength: 4 }), (sessions, cuts) => {
        const whole = findFocusBlocks(sessions).blocks;
        const points = [...new Set(cuts.map((cut) => cut % (sessions.length + 1)))].sort(
          (a, b) => a - b,
        );
        let state = findFocusBlocks([]).state;
        const parts: FoundFocusBlock[][] = [];
        let from = 0;
        for (const to of [...points, sessions.length]) {
          const result = findFocusBlocks(sessions.slice(from, to), state);
          parts.push(result.blocks);
          state = result.state;
          from = to;
        }
        expect(byStart(...parts)).toEqual(whole);
      }),
      { numRuns: 300 },
    );
  });

  it('covers every unbroken stretch of 25 minutes on one project or app with a block of it', () => {
    const keyOf = (s: PreparedSession) => s.projectId ?? `app:${s.app.toLowerCase()}`;
    const blockKey = (b: FoundFocusBlock) => b.projectId ?? `app:${b.app?.toLowerCase()}`;
    fc.assert(
      fc.property(day, (sessions) => {
        const { blocks } = findFocusBlocks(sessions);
        // Runs of one key with nothing else between, and no gap past the idle cutoff.
        const runs: PreparedSession[][] = [];
        for (const session of sessions) {
          const run = runs.at(-1);
          const last = run?.at(-1);
          if (
            run &&
            last &&
            keyOf(last) === keyOf(session) &&
            session.startMs - last.endMs <= DEFAULT_FOCUS_OPTIONS.gapMs
          ) {
            run.push(session);
          } else {
            runs.push([session]);
          }
        }
        for (const run of runs) {
          // A very short first visit doesn't start a block.
          const from = run.findIndex((s) => s.continues || s.endMs - s.startMs >= 15 * SECOND);
          if (from < 0) continue;
          const counted = run.slice(from);
          const ms = counted.reduce((sum, s) => sum + s.endMs - s.startMs, 0);
          if (ms < DEFAULT_FOCUS_OPTIONS.minMs) continue;
          const start = counted[0]?.startMs ?? 0;
          const end = counted.at(-1)?.endMs ?? 0;
          const key = keyOf(counted[0] as PreparedSession);
          expect(
            blocks.some((b) => blockKey(b) === key && b.startMs <= start && b.endMs >= end),
          ).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('gives blocks that are long enough, never overlap and count no more than their length', () => {
    fc.assert(
      fc.property(day, (sessions) => {
        const { blocks } = findFocusBlocks(sessions);
        blocks.forEach((block, index) => {
          expect(block.activeMs).toBeGreaterThanOrEqual(DEFAULT_FOCUS_OPTIONS.minMs);
          expect(block.activeMs).toBeLessThanOrEqual(block.endMs - block.startMs);
          expect(block.projectId === null).toBe(block.app !== null);
          if (index > 0) {
            expect(block.startMs).toBeGreaterThanOrEqual(blocks[index - 1]?.endMs ?? 0);
          }
        });
      }),
      { numRuns: 300 },
    );
  });
});
