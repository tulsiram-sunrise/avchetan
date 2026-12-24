import { describe, expect, it } from 'vitest';
import {
  appMatches,
  type ContextRuleInput,
  matchRules,
  parseTitlePattern,
  type RuleMatch,
  ruleOutcome,
} from './rules';

const editor = {
  app: 'Code.exe',
  app_name: 'Visual Studio Code',
  window_title: 'api.ts — client-site — Visual Studio Code',
};

const rule = (overrides: Partial<ContextRuleInput>): ContextRuleInput => ({
  id: 'rule-1',
  appPattern: 'Code.exe',
  titlePattern: null,
  projectId: null,
  tagPaths: [],
  ...overrides,
});

const projectOf = (context: typeof editor, rules: ContextRuleInput[]) =>
  ruleOutcome(matchRules(context, rules)).projectId;

describe('matchRules', () => {
  it('matches the app by file name with wildcards, whatever the case', () => {
    expect(appMatches('code.EXE', 'Code.exe')).toBe(true);
    expect(appMatches('Code*.exe', 'Code - Insiders.exe')).toBe(true);
    expect(appMatches('Code.exe', 'Codex.exe')).toBe(false);
    expect(appMatches('', 'Code.exe')).toBe(false);
  });

  it('needs the title to contain the text, whatever the case', () => {
    const rules = [rule({ titlePattern: 'CLIENT-SITE', projectId: 'p1', tagPaths: ['Work'] })];
    expect(matchRules(editor, rules)).toEqual([
      { rule_id: 'rule-1', project_id: 'p1', tag_paths: ['work'], level: 1, text_length: 11 },
    ]);
    expect(matchRules({ ...editor, window_title: 'other — Code' }, rules)).toEqual([]);
  });

  it('turns the named part of a pattern into the {project} tag', () => {
    const rules = [
      rule({
        titlePattern: '/— (?<project>[^—]+) — Visual Studio Code$/',
        tagPaths: ['{project}', 'code'],
      }),
    ];
    expect(
      matchRules({ ...editor, window_title: 'a.ts — Side Projects — Visual Studio Code' }, rules)[0]
        ?.tag_paths,
    ).toEqual(['side-project', 'code']);
  });

  it('drops a {project} tag when the pattern named nothing', () => {
    const rules = [rule({ titlePattern: 'client-site', tagPaths: ['{project}', 'code'] })];
    expect(matchRules(editor, rules)[0]?.tag_paths).toEqual(['code']);
  });

  it('never matches, and never throws, on a broken pattern', () => {
    expect(parseTitlePattern('/(unclosed/').kind).toBe('invalid');
    expect(matchRules(editor, [rule({ titlePattern: '/(unclosed/' })])).toEqual([]);
  });

  it('needs a title for a title rule (browsers keep none)', () => {
    const browser = { app: 'Code.exe', app_name: 'Code' };
    expect(matchRules(browser, [rule({ titlePattern: 'client-site' })])).toEqual([]);
    expect(matchRules(browser, [rule({})])).toHaveLength(1);
  });

  it('says how specific each match is', () => {
    const matches = matchRules(editor, [
      rule({ id: 'app-title', titlePattern: 'client' }),
      rule({ id: 'any-title', appPattern: '*', titlePattern: '/client-\\w+/' }),
      rule({ id: 'app-only' }),
    ]);
    expect(matches.map(({ rule_id, level, text_length }) => [rule_id, level, text_length])).toEqual(
      [
        ['app-title', 1, 6],
        ['any-title', 2, 11],
        ['app-only', 3, 0],
      ],
    );
  });
});

describe('ruleOutcome: the most specific match wins', () => {
  const appDefault = rule({ id: 'default', projectId: 'engineering' });
  const word = rule({ id: 'word', appPattern: '*', titlePattern: 'client-site', projectId: 'cs' });

  it('a title part beats the app default, whichever is older', () => {
    expect(projectOf(editor, [appDefault, word])).toBe('cs');
    expect(projectOf(editor, [word, appDefault])).toBe('cs');
  });

  it('the app with a title part beats a title part in any app', () => {
    const appAndTitle = rule({ id: 'a', titlePattern: 'site', projectId: 'code-work' });
    expect(projectOf(editor, [word, appAndTitle, appDefault])).toBe('code-work');
  });

  it('inside a level the longest matched text wins', () => {
    const short = rule({ id: 's', appPattern: '*', titlePattern: 'client', projectId: 'p-short' });
    expect(projectOf(editor, [short, word])).toBe('cs');
    expect(projectOf(editor, [word, short])).toBe('cs');
  });

  it('a tie falls to the next level', () => {
    const other = rule({ id: 'o', appPattern: '*', titlePattern: 'CLIENT-SITE', projectId: 'p2' });
    expect(projectOf(editor, [word, other, appDefault])).toBe('engineering');
  });

  it('with a tie and nothing below it, there is no project', () => {
    const other = rule({ id: 'o', appPattern: '*', titlePattern: 'client-site', projectId: 'p2' });
    expect(projectOf(editor, [word, other])).toBeNull();
    const secondDefault = rule({ id: 'd2', appPattern: 'Code*.exe', projectId: 'p3' });
    expect(projectOf(editor, [appDefault, secondDefault])).toBeNull();
  });

  it('rules that agree on the project are no tie', () => {
    const same = rule({
      id: 'same',
      appPattern: '*',
      titlePattern: 'client-site',
      projectId: 'cs',
    });
    expect(projectOf(editor, [word, same])).toBe('cs');
  });

  it('a rule without a project never takes it away, and every rule gives its tags', () => {
    const tagOnly = rule({ id: 't', titlePattern: 'client-site — Visual', tagPaths: ['code'] });
    const outcome = ruleOutcome(
      matchRules(editor, [tagOnly, { ...appDefault, tagPaths: ['work', 'code'] }]),
    );
    expect(outcome).toEqual({ projectId: 'engineering', tagPaths: ['code', 'work'] });
  });

  it('entries saved before v0.8.1 keep the first rule with a project', () => {
    const stored: RuleMatch[] = [
      { rule_id: 'a', project_id: null, tag_paths: ['code'] },
      { rule_id: 'b', project_id: 'p1', tag_paths: ['work'] },
      { rule_id: 'c', project_id: 'p2', tag_paths: [] },
    ];
    expect(ruleOutcome(stored)).toEqual({ projectId: 'p1', tagPaths: ['code', 'work'] });
  });
});
