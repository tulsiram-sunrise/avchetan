import { describe, expect, it } from 'vitest';
import type { ContextRuleInput } from '../context/rules';
import { EMPTY_FOCUS_STATE, findFocusBlocks, focusBlockFields } from './focus';
import { bucketsFrom, isLateHour, screenDayOf, splitIntoHours } from './hours';
import { type PreparedSession, prepareSessions, type ScreenSession } from './sessions';

const MIN = 60_000;
/** 2026-12-18 10:00 UTC. */
const T0 = Date.parse('2026-12-18T10:00:00.000Z');
const PROJECT = '01900000-0000-7000-8000-00000000000a';
const OTHER_PROJECT = '01900000-0000-7000-8000-00000000000b';

let seq = 0;
function raw(app: string, from: number, to: number, over: Partial<ScreenSession> = {}) {
  seq += 1;
  return {
    seq,
    startedAtMs: T0 + from * MIN,
    endedAtMs: T0 + to * MIN,
    app,
    appName: app.replace('.exe', ''),
    title: '',
    watching: false,
    continues: false,
    ...over,
  } satisfies ScreenSession;
}

function prepared(
  app: string,
  from: number,
  to: number,
  over: Partial<PreparedSession> = {},
): PreparedSession {
  return {
    seq: from,
    startMs: T0 + from * MIN,
    endMs: T0 + to * MIN,
    app,
    appName: app.replace('.exe', ''),
    projectId: null,
    contextName: null,
    tagPaths: [],
    watching: false,
    continues: false,
    ...over,
  };
}

const rule = (over: Partial<ContextRuleInput>): ContextRuleInput => ({
  id: 'r1',
  appPattern: 'Code.exe',
  titlePattern: null,
  projectId: null,
  tagPaths: [],
  ...over,
});

describe('prepareSessions', () => {
  it('drops denied and ignored apps, matches rules and keeps no title', () => {
    const out = prepareSessions(
      [
        raw('Code.exe', 0, 10, { title: 'avchetan — main.rs' }),
        raw('KeePass.exe', 10, 11),
        raw('Spotify.exe', 11, 20),
        raw('chrome.exe', 20, 30, { title: 'Avchetan PR' }),
      ],
      {
        denyList: ['keepass.exe'],
        ignoredApps: ['SPOTIFY.EXE'],
        rules: [
          rule({ projectId: PROJECT, tagPaths: ['code'] }),
          rule({
            id: 'r2',
            appPattern: 'chrome.exe',
            titlePattern: 'avchetan',
            projectId: PROJECT,
          }),
        ],
      },
    );
    expect(out.map((s) => [s.app, s.projectId, s.tagPaths])).toEqual([
      ['Code.exe', PROJECT, ['code']],
      ['chrome.exe', PROJECT, []],
    ]);
    expect(JSON.stringify(out)).not.toContain('main.rs');
    expect(JSON.stringify(out)).not.toContain('PR');
  });
});

describe('splitIntoHours', () => {
  it('cuts at local hours, also in a half-hour zone', () => {
    // 10:50–11:20 UTC.
    const utc = splitIntoHours(T0 + 50 * MIN, T0 + 80 * MIN, 'UTC');
    expect(utc.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      [10, 10],
      [11, 20],
    ]);
    // In India the same stretch is 16:20–16:50: one hour.
    const india = splitIntoHours(T0 + 50 * MIN, T0 + 80 * MIN, 'Asia/Kolkata');
    expect(india.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([[16, 30]]);
    // 10:20–10:50 UTC is 15:50–16:20 there: two.
    const across = splitIntoHours(T0 + 20 * MIN, T0 + 50 * MIN, 'Asia/Kolkata');
    expect(across.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      [15, 10],
      [16, 20],
    ]);
  });

  it('puts a stretch across midnight on both dates', () => {
    const start = Date.parse('2026-12-18T23:40:00.000Z');
    const pieces = splitIntoHours(start, start + 40 * MIN, 'UTC');
    expect(pieces.map((p) => [p.date, p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      ['2026-12-18', 23, 20],
      ['2026-12-19', 0, 20],
    ]);
  });

  it('keeps the repeated hour as one when clocks go back, and skips the missing one', () => {
    // New York, 2026-11-01: 1:00–2:00 happens twice (05:00–07:00 UTC).
    const back = splitIntoHours(
      Date.parse('2026-11-01T05:00:00.000Z'),
      Date.parse('2026-11-01T07:00:00.000Z'),
      'America/New_York',
    );
    expect(back.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([[1, 120]]);
    // 2026-03-08: 2:00 never happens; 1:30–3:30 local is 06:30–07:30 UTC.
    const forward = splitIntoHours(
      Date.parse('2026-03-08T06:30:00.000Z'),
      Date.parse('2026-03-08T07:30:00.000Z'),
      'America/New_York',
    );
    expect(forward.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      [1, 30],
      [3, 30],
    ]);
  });

  it('cuts at the change in a zone whose clocks change inside an hour', () => {
    // Chatham, 2024-09-29: 02:45 becomes 03:45 (14:00 UTC). 02:00–04:15 local.
    const forward = splitIntoHours(
      Date.parse('2024-09-28T13:15:00.000Z'),
      Date.parse('2024-09-28T14:30:00.000Z'),
      'Pacific/Chatham',
    );
    expect(forward.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      [2, 45],
      [3, 15],
      [4, 15],
    ]);
    // 2025-04-06: 03:45 becomes 02:45 again (14:00 UTC). 03:00 to 03:15 the second time.
    const back = splitIntoHours(
      Date.parse('2025-04-05T13:15:00.000Z'),
      Date.parse('2025-04-05T14:30:00.000Z'),
      'Pacific/Chatham',
    );
    expect(back.map((p) => [p.hour, (p.endMs - p.startMs) / MIN])).toEqual([
      [3, 45],
      [2, 15],
      [3, 15],
    ]);
  });
});

describe('bucketsFrom', () => {
  it('adds up seconds, visits and the longest stretch per hour, app and project', () => {
    const buckets = bucketsFrom(
      [
        prepared('Code.exe', 0, 20),
        prepared('Code.exe', 20, 30, { continues: true }),
        prepared('Slack.exe', 30, 31),
        prepared('Code.exe', 31, 45),
        prepared('Code.exe', 45, 75, { projectId: PROJECT, tagPaths: ['work'] }),
      ],
      'UTC',
    );
    expect(buckets).toEqual([
      expect.objectContaining({
        hour: 10,
        app: 'Code.exe',
        projectId: null,
        activeSec: 44 * 60,
        switchCount: 2,
        maxStreakSec: 30 * 60,
      }),
      expect.objectContaining({ hour: 10, app: 'Slack.exe', activeSec: 60, switchCount: 1 }),
      expect.objectContaining({
        hour: 10,
        projectId: PROJECT,
        tagPaths: ['work'],
        activeSec: 15 * 60,
        switchCount: 1,
        maxStreakSec: 15 * 60,
      }),
      expect.objectContaining({
        hour: 11,
        projectId: PROJECT,
        activeSec: 15 * 60,
        switchCount: 0,
        maxStreakSec: 15 * 60,
      }),
    ]);
  });

  it('counts a very short visit in the total but not as a switch', () => {
    const [bucket] = bucketsFrom(
      [
        {
          ...prepared('Slack.exe', 0, 0),
          endMs: T0 + 10_000,
        },
      ],
      'UTC',
    );
    expect(bucket).toMatchObject({ activeSec: 10, switchCount: 0, maxStreakSec: 10 });
  });

  it('counts time an app is watched', () => {
    const [bucket] = bucketsFrom([prepared('Zoom.exe', 0, 50, { watching: true })], 'UTC');
    expect(bucket?.activeSec).toBe(50 * 60);
  });
});

describe('late nights', () => {
  it('gives the hours after midnight to the night before', () => {
    expect(screenDayOf('2026-12-19', 1)).toBe('2026-12-18');
    expect(screenDayOf('2026-12-19', 4)).toBe('2026-12-19');
    expect([22, 23, 0, 3, 4].map(isLateHour)).toEqual([false, true, true, true, false]);
  });
});

describe('findFocusBlocks', () => {
  it('finds 25 minutes on one project, through short breaks that don\u2019t count', () => {
    const { blocks } = findFocusBlocks([
      prepared('Code.exe', 0, 15, { projectId: PROJECT }),
      prepared('Slack.exe', 15, 16),
      prepared('chrome.exe', 16, 16.5, { projectId: PROJECT }),
      prepared('Code.exe', 16.5, 30, { projectId: PROJECT }),
    ]);
    expect(blocks).toEqual([
      { startMs: T0, endMs: T0 + 30 * MIN, activeMs: 29 * MIN, projectId: PROJECT, app: null },
    ]);
  });

  it('ends a block after more than 2 minutes elsewhere, and starts the next from there', () => {
    const { blocks } = findFocusBlocks([
      prepared('Code.exe', 0, 30, { projectId: PROJECT }),
      prepared('WINWORD.EXE', 30, 60, { projectId: OTHER_PROJECT }),
    ]);
    expect(blocks.map((b) => [b.projectId, (b.startMs - T0) / MIN, (b.endMs - T0) / MIN])).toEqual([
      [PROJECT, 0, 30],
      [OTHER_PROJECT, 30, 60],
    ]);
  });

  it('ends a block when nothing is recorded for longer than the idle cutoff', () => {
    const { blocks } = findFocusBlocks([prepared('Code.exe', 0, 20), prepared('Code.exe', 24, 40)]);
    expect(blocks).toEqual([]);
    const short = findFocusBlocks([prepared('Code.exe', 0, 20), prepared('Code.exe', 22, 40)]);
    expect(short.blocks).toEqual([
      expect.objectContaining({ app: 'Code.exe', activeMs: 38 * MIN }),
    ]);
  });

  it('keeps a block going across writes, and a short visit starts nothing', () => {
    const first = findFocusBlocks([
      { ...prepared('Slack.exe', 0, 0), endMs: T0 + 5_000 },
      prepared('Code.exe', 1, 20),
    ]);
    expect(first.blocks).toEqual([]);
    const second = findFocusBlocks(
      [prepared('Code.exe', 20, 40, { continues: true })],
      first.state,
    );
    expect(second.blocks).toEqual([
      expect.objectContaining({ startMs: T0 + MIN, endMs: T0 + 40 * MIN, app: 'Code.exe' }),
    ]);
    expect(findFocusBlocks([], EMPTY_FOCUS_STATE).blocks).toEqual([]);
  });

  it('dates a block by its local start', () => {
    const start = Date.parse('2026-12-18T19:00:00.000Z');
    const fields = focusBlockFields(
      { startMs: start, endMs: start + 40 * MIN, activeMs: 39 * MIN, projectId: null, app: 'a' },
      'Asia/Kolkata',
    );
    expect(fields).toEqual({
      loggedDate: '2026-12-19',
      startedAt: '2026-12-18T19:00:00.000Z',
      endedAt: '2026-12-18T19:40:00.000Z',
      activeSec: 39 * 60,
      projectId: null,
      app: 'a',
    });
  });
});
