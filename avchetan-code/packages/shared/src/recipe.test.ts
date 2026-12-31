import { describe, expect, it } from 'vitest';
import {
  commandBodySchema,
  isRecipeName,
  MAX_RECIPE_STEPS,
  readRecipe,
  recipeNameKey,
  shortcutBodySchema,
} from './recipe';

const steps = (...list: unknown[]) => commandBodySchema.safeParse({ steps: list }).success;
const log = { do: 'log', text: 'Done for today' };

describe('a command’s steps', () => {
  it('takes every kind of step', () => {
    expect(
      steps(
        log,
        { do: 'add_task', title: 'Fix: {words}', due: 'monday' },
        { do: 'done', words: 'plan' },
        { do: 'show', what: 'tasks_done', when: 'yesterday' },
        { do: 'show', what: 'entries', when: 'last_7_days', words: null, tag: 'health' },
        { do: 'brief' },
        { do: 'sync' },
        { do: 'open', page: 'tasks' },
      ),
    ).toBe(true);
    expect(steps({ do: 'show', what: 'waiting_on' }, { do: 'lock' })).toBe(true);
  });

  it('refuses no steps, too many, and empty text', () => {
    expect(steps()).toBe(false);
    expect(steps(...Array.from({ length: MAX_RECIPE_STEPS }, () => log))).toBe(true);
    expect(steps(...Array.from({ length: MAX_RECIPE_STEPS + 1 }, () => log))).toBe(false);
    expect(steps({ do: 'log', text: '  ' })).toBe(false);
  });

  it('refuses unknown steps, days and fields', () => {
    expect(steps({ do: 'send_email', to: 'someone' })).toBe(false);
    expect(steps({ do: 'add_task', title: 'Plan', due: 'next month' })).toBe(false);
    expect(steps({ do: 'add_task', title: 'Plan', due: null, remindAt: '09:00' })).toBe(false);
    expect(steps({ do: 'show', what: 'waiting_on', when: 'today' })).toBe(false);
  });

  it('lets only the last step leave the capture box', () => {
    for (const leaving of [
      { do: 'find', words: 'x' },
      { do: 'open', page: 'tasks' },
      { do: 'lock' },
    ]) {
      expect(steps(log, leaving)).toBe(true);
      expect(steps(leaving, log)).toBe(false);
    }
  });
});

describe('a shortcut’s values', () => {
  const gym = {
    title: 'Workout',
    categoryId: '01900000-0000-7000-8000-000000000001',
    projectId: null,
    tagPaths: [],
    metrics: { duration_min: 60, intensity: 'high' },
    numberMetric: 'duration_min',
  };

  it('takes one activity, with or without a metric for the typed number', () => {
    expect(shortcutBodySchema.safeParse(gym).success).toBe(true);
    expect(shortcutBodySchema.safeParse({ ...gym, numberMetric: null }).success).toBe(true);
  });

  it('refuses a typed number for a metric it hasn’t got, or that isn’t a number', () => {
    for (const numberMetric of ['distance_km', 'intensity', 'constructor']) {
      expect(shortcutBodySchema.safeParse({ ...gym, numberMetric }).success).toBe(false);
    }
  });
});

describe('reading a stored recipe', () => {
  it('gives null for a kind or step this version doesn’t know', () => {
    expect(readRecipe('command', { steps: [log] })).toMatchObject({ kind: 'command' });
    expect(readRecipe('command', { steps: [log, { do: 'timer', minutes: 5 }] })).toBeNull();
    expect(readRecipe('command', { steps: [log], every: 'day' })).toBeNull();
    expect(readRecipe('shortcut', { steps: [log] })).toBeNull();
    expect(readRecipe('trigger', { steps: [log] })).toBeNull();
  });
});

describe('names', () => {
  it('compares them in lower case, trimmed and composed', () => {
    expect(recipeNameKey(' Gym ')).toBe('gym');
    expect(recipeNameKey('CAFE\u0301')).toBe('caf\u00e9');
  });

  it('takes one word in any language', () => {
    for (const name of ['gym', 'stand-up', 'ab', '5k', 'योग', 'दौड़ना', 'a'.repeat(24)]) {
      expect([name, isRecipeName(recipeNameKey(name))]).toEqual([name, true]);
    }
  });

  it('refuses the rest', () => {
    for (const name of ['', 'a', 'Gym', 'two words', '/gym', '-gym', '45', '4-5', 'a'.repeat(25)]) {
      expect([name, isRecipeName(name)]).toEqual([name, false]);
    }
  });
});
