import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLLOW_APPS, EMPTY_FOLLOW_STATE, followProjects } from './follow';
import type { PreparedSession } from './sessions';

const MIN = 60_000;
const options = { apps: DEFAULT_FOLLOW_APPS, maxMs: 10 * MIN };

let seq = 0;
function visit(
  app: string,
  from: number,
  to: number,
  over: Partial<PreparedSession> = {},
): PreparedSession {
  seq += 1;
  return {
    seq,
    startMs: from * MIN,
    endMs: to * MIN,
    app,
    appName: app,
    projectId: null,
    contextName: null,
    tagPaths: [],
    watching: false,
    continues: false,
    ...over,
  };
}

const projects = (sessions: readonly PreparedSession[]) =>
  sessions.map((session) => [session.app, session.projectId]);

describe('followProjects', () => {
  it('gives a short visit the project before it, and leaves a long one with none', () => {
    const result = followProjects(
      [
        visit('Code.exe', 0, 30, { projectId: 'avchetan' }),
        visit('chrome.exe', 30, 38),
        visit('Code.exe', 38, 50, { projectId: 'avchetan' }),
        visit('chrome.exe', 50, 110),
        visit('Code.exe', 110, 120, { projectId: 'avchetan' }),
      ],
      EMPTY_FOLLOW_STATE,
      options,
      true,
    );
    expect(projects(result.sessions)).toEqual([
      ['Code.exe', 'avchetan'],
      ['chrome.exe', 'avchetan'],
      ['Code.exe', 'avchetan'],
      ['chrome.exe', null],
      ['Code.exe', 'avchetan'],
    ]);
  });

  it('counts the whole visit, across new titles, against the limit', () => {
    const result = followProjects(
      [
        visit('Code.exe', 0, 30, { projectId: 'p' }),
        visit('chrome.exe', 30, 36),
        visit('chrome.exe', 36, 42, { continues: true }),
        visit('Code.exe', 42, 50, { projectId: 'p' }),
      ],
      EMPTY_FOLLOW_STATE,
      options,
      true,
    );
    expect(projects(result.sessions).slice(1, 3)).toEqual([
      ['chrome.exe', null],
      ['chrome.exe', null],
    ]);
  });

  it('keeps a window that names its own project, and never touches other apps', () => {
    const result = followProjects(
      [
        visit('Code.exe', 0, 30, { projectId: 'p1' }),
        visit('chrome.exe', 30, 33, { projectId: 'p2' }),
        visit('WINWORD.EXE', 33, 35),
      ],
      EMPTY_FOLLOW_STATE,
      options,
      true,
    );
    expect(projects(result.sessions)).toEqual([
      ['Code.exe', 'p1'],
      ['chrome.exe', 'p2'],
      ['WINWORD.EXE', null],
    ]);
  });

  it('holds a short visit still going at a timer save, and judges it at the next', () => {
    const first = followProjects(
      [visit('Code.exe', 0, 30, { projectId: 'p' }), visit('WindowsTerminal.exe', 30, 33)],
      EMPTY_FOLLOW_STATE,
      options,
      false,
    );
    expect(projects(first.sessions)).toEqual([['Code.exe', 'p']]);
    expect(first.held).toHaveLength(1);

    const second = followProjects(
      [...first.held, visit('Code.exe', 33, 40, { projectId: 'p' })],
      first.state,
      options,
      false,
    );
    expect(projects(second.sessions)).toEqual([
      ['WindowsTerminal.exe', 'p'],
      ['Code.exe', 'p'],
    ]);
  });

  it('writes a visit still going once it is past the limit, and its rest stays with none', () => {
    const first = followProjects(
      [visit('Code.exe', 0, 30, { projectId: 'p' }), visit('chrome.exe', 30, 45)],
      EMPTY_FOLLOW_STATE,
      options,
      false,
    );
    expect(projects(first.sessions)).toEqual([
      ['Code.exe', 'p'],
      ['chrome.exe', null],
    ]);
    const second = followProjects(
      [visit('chrome.exe', 45, 47, { continues: true })],
      first.state,
      options,
      false,
    );
    // Not held, and not given the project: it is the same long visit.
    expect(projects(second.sessions)).toEqual([['chrome.exe', null]]);
  });

  it('does nothing when turned off', () => {
    const sessions = [visit('Code.exe', 0, 30, { projectId: 'p' }), visit('chrome.exe', 30, 32)];
    const result = followProjects(sessions, EMPTY_FOLLOW_STATE, { ...options, maxMs: 0 }, false);
    expect(result.sessions).toEqual(sessions);
    expect(result.held).toEqual([]);
  });
});
