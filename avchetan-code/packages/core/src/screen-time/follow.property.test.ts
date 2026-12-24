import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLLOW_APPS, EMPTY_FOLLOW_STATE, followProjects } from './follow';
import type { PreparedSession } from './sessions';

// Property tests for apps that follow your project (v0.8.1 Day 4).

const MINUTE = 60_000;
const options = { apps: DEFAULT_FOLLOW_APPS, maxMs: 10 * MINUTE };

/** Sessions oldest first: editors with projects, browsers and chats sometimes with their own. */
const sessions: fc.Arbitrary<PreparedSession[]> = fc
  .array(
    fc.record({
      gapMs: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5 * MINUTE })),
      lengthMs: fc.integer({ min: 1_000, max: 15 * MINUTE }),
      app: fc.constantFrom('Code.exe', 'chrome.exe', 'Slack.exe', 'WINWORD.EXE'),
      project: fc.constantFrom(null, null, 'p1', 'p2'),
      continues: fc.boolean(),
    }),
    { maxLength: 40 },
  )
  .map((specs) => {
    let at = Date.parse('2026-12-24T09:00:00.000Z');
    const out: PreparedSession[] = [];
    for (const spec of specs) {
      at += spec.gapMs;
      const previous = out.at(-1);
      out.push({
        seq: out.length + 1,
        startMs: at,
        endMs: at + spec.lengthMs,
        app: spec.app,
        appName: spec.app,
        projectId: spec.project,
        contextName: null,
        tagPaths: [],
        watching: false,
        continues:
          spec.continues && spec.gapMs === 0 && previous !== undefined && previous.app === spec.app,
      });
      at += spec.lengthMs;
    }
    return out;
  });

const isFollow = (app: string) => app === 'chrome.exe' || app === 'Slack.exe';

describe('followProjects (properties)', () => {
  it('writes or holds every session once, in order, with its time', () => {
    fc.assert(
      fc.property(sessions, fc.boolean(), (input, final) => {
        const result = followProjects(input, EMPTY_FOLLOW_STATE, options, final);
        const all = [...result.sessions, ...result.held];
        expect(all.map((s) => [s.seq, s.startMs, s.endMs])).toEqual(
          input.map((s) => [s.seq, s.startMs, s.endMs]),
        );
        if (final) expect(result.held).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('changes only follow apps with no project of their own', () => {
    fc.assert(
      fc.property(sessions, (input) => {
        const { sessions: out } = followProjects(input, EMPTY_FOLLOW_STATE, options, true);
        out.forEach((session, index) => {
          const before = input[index] as PreparedSession;
          if (session.projectId !== before.projectId) {
            expect(isFollow(before.app)).toBe(true);
            expect(before.projectId).toBeNull();
          }
        });
      }),
      { numRuns: 300 },
    );
  });

  it('borrows only the project just before, and never for a visit past the limit', () => {
    fc.assert(
      fc.property(sessions, (input) => {
        const { sessions: out } = followProjects(input, EMPTY_FOLLOW_STATE, options, true);
        out.forEach((session, index) => {
          if (session.projectId === (input[index] as PreparedSession).projectId) return;
          // The visit this session belongs to, and what came before it.
          let start = index;
          while (start > 0 && (out[start] as PreparedSession).continues) start -= 1;
          let end = index;
          while (end + 1 < out.length && (out[end + 1] as PreparedSession).continues) end += 1;
          const visit = out.slice(start, end + 1);
          const length = visit.reduce((sum, s) => sum + s.endMs - s.startMs, 0);
          expect(length).toBeLessThanOrEqual(options.maxMs);
          expect(session.projectId).toBe(out[start - 1]?.projectId ?? null);
        });
      }),
      { numRuns: 300 },
    );
  });

  it('gives the same projects whether the sessions come in one save or two', () => {
    fc.assert(
      fc.property(sessions, fc.nat(), (input, cut) => {
        const at = input.length === 0 ? 0 : cut % (input.length + 1);
        const once = followProjects(input, EMPTY_FOLLOW_STATE, options, true).sessions;
        const first = followProjects(input.slice(0, at), EMPTY_FOLLOW_STATE, options, false);
        const second = followProjects(
          [...first.held, ...input.slice(at)],
          first.state,
          options,
          true,
        );
        const twice = [...first.sessions, ...second.sessions];
        expect(twice.map((s) => [s.seq, s.projectId])).toEqual(
          once.map((s) => [s.seq, s.projectId]),
        );
      }),
      { numRuns: 500 },
    );
  });
});
