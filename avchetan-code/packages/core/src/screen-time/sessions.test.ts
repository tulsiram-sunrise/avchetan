import { describe, expect, it } from 'vitest';
import type { ContextRuleInput } from '../context/rules';
import { prepareSessions, type ScreenSession } from './sessions';

/** Screen time's project from window rules (screen-time-projects.md §1). */

const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const MIN = 60_000;

const session = (seq: number, title: string): ScreenSession => ({
  seq,
  startedAtMs: T0 + seq * 10 * MIN,
  endedAtMs: T0 + (seq + 1) * 10 * MIN,
  app: 'Code.exe',
  appName: 'Visual Studio Code',
  title,
  watching: false,
  continues: false,
});

const rule = (over: Partial<ContextRuleInput>): ContextRuleInput => ({
  id: 'r',
  appPattern: 'Code.exe',
  titlePattern: null,
  projectId: null,
  tagPaths: [],
  ...over,
});

describe('prepareSessions: the most specific rule gives the project', () => {
  it('splits one app between its folders, with the app default for the rest', () => {
    const out = prepareSessions(
      [
        session(0, 'a.ts — client-site — Visual Studio Code'),
        session(1, 'b.ts — avchetan — Visual Studio Code'),
        session(2, 'c.ts — scratch — Visual Studio Code'),
      ],
      {
        denyList: [],
        ignoredApps: [],
        rules: [
          // Assign to project in v0.8.0 made this one first.
          rule({ id: 'default', projectId: 'engineering', tagPaths: ['code'] }),
          rule({ id: 'cs', appPattern: '*', titlePattern: 'client-site', projectId: 'cs' }),
          rule({ id: 'av', titlePattern: '/— avchetan —/', projectId: 'avchetan' }),
        ],
      },
    );
    expect(out.map((s) => [s.projectId, s.tagPaths])).toEqual([
      ['cs', ['code']],
      ['avchetan', ['code']],
      ['engineering', ['code']],
    ]);
  });
});
