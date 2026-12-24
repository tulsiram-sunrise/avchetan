import { describe, expect, it } from 'vitest';
import {
  checkRecognitionWords,
  isRecognitionRule,
  parseRecognitionWords,
  planRecognitionWords,
  type RecognitionRuleInput,
  recognitionWordsOf,
} from './recognition-words';

const rule = (over: Partial<RecognitionRuleInput>): RecognitionRuleInput => ({
  id: 'r',
  appPattern: '*',
  titlePattern: 'avchetan',
  projectId: 'p1',
  tagPaths: [],
  enabled: true,
  ...over,
});

describe('recognition words', () => {
  it('reads words separated by commas or lines, once each, never as a pattern', () => {
    expect(
      parseRecognitionWords('avchetan, Avchetan-App\n  client   site ,, AVCHETAN, /x+/'),
    ).toEqual(['avchetan', 'Avchetan-App', 'client site', 'x+']);
  });

  it('needs at least 3 characters', () => {
    expect(() => checkRecognitionWords(['avc'])).not.toThrow();
    expect(() => checkRecognitionWords(['cs'])).toThrow(/at least 3/);
  });

  it('is an any-app rule with plain text, a project and no tags', () => {
    expect(isRecognitionRule(rule({}))).toBe(true);
    expect(isRecognitionRule(rule({ appPattern: 'Code.exe' }))).toBe(false);
    expect(isRecognitionRule(rule({ titlePattern: '/avc.*/' }))).toBe(false);
    expect(isRecognitionRule(rule({ projectId: null }))).toBe(false);
    expect(isRecognitionRule(rule({ tagPaths: ['work'] }))).toBe(false);
  });

  it('lists a project’s words, turned-off ones too', () => {
    const rules = [
      rule({ id: 'a' }),
      rule({ id: 'b', titlePattern: 'avc-app', enabled: false }),
      rule({ id: 'c', titlePattern: 'other', projectId: 'p2' }),
    ];
    expect(recognitionWordsOf(rules, 'p1')).toEqual(['avchetan', 'avc-app']);
  });

  it('plans adds, removals and turning back on, case ignored', () => {
    const rules = [
      rule({ id: 'keep' }),
      rule({ id: 'drop', titlePattern: 'old-name' }),
      rule({ id: 'off', titlePattern: 'avc-app', enabled: false }),
    ];
    expect(planRecognitionWords(rules, 'p1', ['AVCHETAN', 'avc-app', 'new-word'])).toEqual({
      add: ['new-word'],
      removeIds: ['drop'],
      enableIds: ['off'],
      taken: null,
    });
  });

  it('notices a word another project has', () => {
    const rules = [rule({ projectId: 'p2' })];
    expect(planRecognitionWords(rules, 'p1', ['Avchetan']).taken).toEqual({
      word: 'avchetan',
      projectId: 'p2',
    });
  });
});
