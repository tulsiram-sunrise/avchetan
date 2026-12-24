import { describe, expect, it } from 'vitest';
import { ruleMatchesOf } from './rules';
import { DEFAULT_CONTEXT_SETTINGS, filterContext, windowContextOf } from './window-context';

const NOW = '2026-11-07T10:00:00.000Z';
const editor = {
  app: 'Code.exe',
  app_name: 'Visual Studio Code',
  window_title: 'api.ts — my-project — Visual Studio Code',
};

describe('filterContext', () => {
  it('keeps the app and title of an ordinary window', () => {
    expect(filterContext(editor, DEFAULT_CONTEXT_SETTINGS, NOW)).toEqual(editor);
  });

  it('keeps nothing when off, paused, or the app is on the deny-list', () => {
    expect(filterContext(editor, { ...DEFAULT_CONTEXT_SETTINGS, enabled: false }, NOW)).toBeNull();
    const paused = { ...DEFAULT_CONTEXT_SETTINGS, pausedUntil: '2026-11-07T10:30:00.000Z' };
    expect(filterContext(editor, paused, NOW)).toBeNull();
    const vault = { app: 'bitwarden.EXE', app_name: 'Bitwarden', window_title: 'Vault' };
    expect(filterContext(vault, DEFAULT_CONTEXT_SETTINGS, NOW)).toBeNull();
  });

  it('records again once the pause is over', () => {
    const ended = { ...DEFAULT_CONTEXT_SETTINGS, pausedUntil: '2026-11-07T09:59:59.999Z' };
    expect(filterContext(editor, ended, NOW)).toEqual(editor);
  });

  it('keeps only the name of a browser, unless page titles are allowed', () => {
    const page = { app: 'msedge.exe', app_name: 'Microsoft Edge', window_title: 'My bank' };
    expect(filterContext(page, DEFAULT_CONTEXT_SETTINGS, NOW)).toEqual({
      app: 'msedge.exe',
      app_name: 'Microsoft Edge',
    });
    const allowed = { ...DEFAULT_CONTEXT_SETTINGS, browserTitles: true };
    expect(filterContext(page, allowed, NOW)).toEqual(page);
  });

  it('shortens long titles and names the app by its file name when it has no description', () => {
    const long = { app: 'tool.exe', app_name: ' ', window_title: 'x'.repeat(500) };
    const kept = filterContext(long, DEFAULT_CONTEXT_SETTINGS, NOW);
    expect(kept?.app_name).toBe('tool');
    const unnamed = { app: 'Notepad.exe', app_name: 'Notepad.exe', window_title: 'a' };
    expect(filterContext(unnamed, DEFAULT_CONTEXT_SETTINGS, NOW)?.app_name).toBe('Notepad');
    expect(kept?.window_title).toHaveLength(200);
  });

  it('keeps nothing when the shell found no window', () => {
    expect(filterContext(null, DEFAULT_CONTEXT_SETTINGS, NOW)).toBeNull();
  });
});

describe('reading an entry context', () => {
  it('reads stored matches and the window, and ignores anything malformed', () => {
    const context = {
      ...editor,
      rule_matches: [{ rule_id: 'r', project_id: null, tag_paths: ['code'] }],
    };
    expect(ruleMatchesOf(context)).toHaveLength(1);
    expect(ruleMatchesOf({ rule_matches: 'nope' })).toEqual([]);
    expect(windowContextOf(context)).toEqual(editor);
    expect(windowContextOf({})).toBeNull();
    expect(windowContextOf({ app: 'x.exe' })).toEqual({ app: 'x.exe', app_name: 'x.exe' });
  });
});
