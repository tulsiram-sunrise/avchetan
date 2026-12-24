import { describe, expect, it } from 'vitest';
import { bucketsFrom } from './hours';
import { prepareSessions, type ScreenSession } from './sessions';

/** A project name for each hour (screen-time-projects.md §3, ADR-0039). */

const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const MIN = 60_000;

let seq = 0;
const session = (app: string, title: string, from: number, to: number): ScreenSession => {
  seq += 1;
  return {
    seq,
    startedAtMs: T0 + from * MIN,
    endedAtMs: T0 + to * MIN,
    app,
    appName: app.replace('.exe', ''),
    title,
    watching: false,
    continues: false,
  };
};

const options = { denyList: [], ignoredApps: [], rules: [] };

describe('context names in screen time', () => {
  const sessions = [
    session('Code.exe', 'main.tsx - avchetan - Visual Studio Code', 0, 20),
    session('Code.exe', 'site.css - client-site - Visual Studio Code', 20, 30),
    session('Code.exe', 'api.ts - avchetan - Visual Studio Code', 30, 40),
    session('WINWORD.EXE', 'Salary review.docx - Word', 40, 50),
    session('chrome.exe', 'PR #176 · avchetan · GitHub - Google Chrome', 50, 55),
  ];

  it('keeps the folder of an editor, and nothing from other apps or titles', () => {
    const prepared = prepareSessions(sessions, options);
    expect(prepared.map((s) => [s.app, s.contextName])).toEqual([
      ['Code.exe', 'avchetan'],
      ['Code.exe', 'client-site'],
      ['Code.exe', 'avchetan'],
      ['WINWORD.EXE', null],
      ['chrome.exe', null],
    ]);
    const kept = JSON.stringify(bucketsFrom(prepared, 'UTC'));
    for (const word of ['main.tsx', 'site.css', 'Salary', 'PR #176', 'GitHub']) {
      expect(kept).not.toContain(word);
    }
  });

  it('adds each name of an app up in its own bucket', () => {
    const buckets = bucketsFrom(prepareSessions(sessions, options), 'UTC');
    const code = buckets.filter((b) => b.app === 'Code.exe');
    expect(code.map((b) => [b.contextName, b.activeSec])).toEqual([
      ['avchetan', 1800],
      ['client-site', 600],
    ]);
  });

  it('keeps no name for an app on Never keep names', () => {
    const prepared = prepareSessions(sessions, { ...options, neverNameApps: ['code.EXE'] });
    expect(prepared.every((s) => s.contextName === null)).toBe(true);
    const code = bucketsFrom(prepared, 'UTC').filter((b) => b.app === 'Code.exe');
    expect(code.map((b) => b.activeSec)).toEqual([2400]);
  });
});
