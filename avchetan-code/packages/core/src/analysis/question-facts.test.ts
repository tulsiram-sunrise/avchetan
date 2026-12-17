import type { LocalDate } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { isPlainTotalsQuestion, periodOf, topicOf } from './question-facts';

const today = '2026-11-24' as LocalDate; // a Tuesday

describe('periodOf', () => {
  it.each([
    ['how much I spend this month', 'this month', '2026-11-01', '2026-11-24'],
    ['how much did I spend last month', 'last month', '2026-10-01', '2026-10-31'],
    ["how much i've slept today", 'today', '2026-11-24', '2026-11-24'],
    ['what did I do yesterday', 'yesterday', '2026-11-23', '2026-11-23'],
    ['steps this week', 'this week', '2026-11-23', '2026-11-24'],
    ['runs last week', 'last week', '2026-11-16', '2026-11-22'],
    ['spent in the last 7 days', 'the last 7 days', '2026-11-18', '2026-11-24'],
    ['money this year', 'this year', '2026-01-01', '2026-11-24'],
    // Sleep counts on the day you wake (test build 5); anything else last night was yesterday.
    ['how long did I sleep last night', 'last night', '2026-11-24', '2026-11-24'],
    ['what did I spend last night', 'last night', '2026-11-23', '2026-11-23'],
  ])('%s', (question, label, from, to) => {
    expect(periodOf(question, today)).toEqual({ label, from, to });
  });

  it('is null without a period', () => {
    expect(periodOf('when did my knee hurt', today)).toBeNull();
  });
});

describe('topicOf', () => {
  it.each([
    ['how much I spend this month', 'spent'],
    ['kitna kharcha hua', 'spent'],
    ["how much i've slept today", 'sleep_h'],
    ['how far did I run, in km', 'distance_km'],
    ['how long did I work this week', 'duration_min'],
  ])('%s', (question, metric) => {
    expect(topicOf(question)?.metric).toBe(metric);
  });

  it('counts work only in the work category', () => {
    expect(topicOf('hours worked today')).toEqual({ metric: 'duration_min', category: 'work' });
  });
});

describe('isPlainTotalsQuestion', () => {
  it.each([
    'How much I spend this month',
    'how much did I spend this month?',
    "how much i've slept today",
    'How much money did I spend last week',
    'how many hours did I work this week',
    'total spent this year',
    'kitna kharcha this month',
    'how long did I sleep last night',
  ])('%s: the app answers', (question) => {
    expect(isPlainTotalsQuestion(question)).toBe(true);
  });

  it.each([
    'how much did I spend on groceries this month',
    'why did I sleep so little this week',
    'did I sleep less than usual this month',
    'how much did I spend this month compared to last month',
  ])('%s: the model answers', (question) => {
    expect(isPlainTotalsQuestion(question)).toBe(false);
  });
});

describe('counting a category the question names (v0.7.0 Day 3)', () => {
  const categories = [
    { slug: 'workout', name: 'Workout' },
    { slug: 'class', name: 'Class' },
    { slug: 'other', name: 'Other' },
  ];

  it('counts the activities of one of the person’s categories when asked how many', () => {
    expect(topicOf('how many workouts did I do this week?', categories)).toEqual({
      category: 'workout',
      counted: true,
    });
    expect(topicOf('how often did I go to class this month', categories)).toEqual({
      category: 'class',
      counted: true,
    });
    expect(topicOf('how many classes last week', categories)).toMatchObject({ category: 'class' });
  });

  it('counts nothing without "how many", an own category, or for "other"', () => {
    expect(topicOf('what workouts did I do this week?', categories)).toBeNull();
    expect(topicOf('how many workouts this week?')).toBeNull();
    expect(topicOf('how many other things this week?', categories)).toBeNull();
  });

  it('keeps a known metric first', () => {
    expect(topicOf('how many steps in workouts this week', categories)).toEqual({
      metric: 'steps',
    });
  });

  it('reads "how far" as distance', () => {
    expect(topicOf('how far did I run in total this month?')).toEqual({ metric: 'distance_km' });
  });

  it('answers a plain count by code', () => {
    expect(isPlainTotalsQuestion('how many workouts did I do this week?', categories)).toBe(true);
    expect(isPlainTotalsQuestion('how many workouts this week, and why so few?', categories)).toBe(
      false,
    );
  });
});
