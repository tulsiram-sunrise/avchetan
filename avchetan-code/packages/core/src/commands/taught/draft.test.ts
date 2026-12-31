import { RECIPE_KINDS } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { STEP_CHOICES, stepText } from './describe';
import { checkCommand, newShow, newStep, recipeNameProblem } from './draft';

describe('recipeNameProblem', () => {
  it('asks for a name, one word, and not a built-in command’s', () => {
    for (const kind of RECIPE_KINDS) {
      expect(recipeNameProblem(kind, ' ')).toBeTruthy();
      expect(recipeNameProblem(kind, 'two words')).toMatch(/one word/);
      expect(recipeNameProblem(kind, '45')).toMatch(/one letter/);
      expect(recipeNameProblem(kind, ' Leaving ')).toBeNull();
    }
    expect(recipeNameProblem('command', 'Days')).toMatch(/already has \/days/);
    // A shortcut is typed without the slash, so it can't clash.
    expect(recipeNameProblem('shortcut', 'days')).toBeNull();
  });
});

describe('checkCommand', () => {
  it('says what each new step still needs', () => {
    for (const { do: kind } of STEP_CHOICES) {
      const checked = checkCommand({ name: 'mine', steps: [newStep(kind)] });
      const needsText = ['log', 'add_task', 'done', 'find'].includes(kind);
      expect(checked.ok).toBe(!needsText);
      if (!checked.ok) expect(checked.steps[0]).toMatch(/^Type /);
    }
  });

  it('returns what to save, tidied', () => {
    const steps = [
      { do: 'log', text: '  Left  ' } as const,
      { ...newShow('entries'), words: ' ', tag: 'work' } as never,
    ];
    expect(checkCommand({ name: ' Leaving ', steps })).toEqual({
      ok: true,
      name: 'leaving',
      body: {
        steps: [
          { do: 'log', text: 'Left' },
          { do: 'show', what: 'entries', when: 'today', words: null, tag: 'work' },
        ],
      },
    });
  });

  it('points at a step that must be last, one that is too long, and the list', () => {
    const log = { do: 'log', text: 'x' } as const;
    const early = checkCommand({ name: 'mine', steps: [newStep('lock'), log] });
    expect(early).toMatchObject({ ok: false, steps: { 0: expect.stringMatching(/last one/) } });
    const long = checkCommand({ name: 'mine', steps: [{ do: 'log', text: 'x'.repeat(1001) }] });
    expect(long).toMatchObject({ ok: false, steps: { 0: expect.stringMatching(/too long/) } });
    expect(checkCommand({ name: 'mine', steps: [] })).toMatchObject({
      list: 'Add at least one step.',
    });
    expect(checkCommand({ name: 'mine', steps: Array(9).fill(log) })).toMatchObject({
      list: 'At most 8 steps.',
    });
    const allowed = { do: 'log', text: 'x'.repeat(1000) } as const;
    expect(checkCommand({ name: 'mine', steps: Array(3).fill(allowed) }).ok).toBe(true);
    expect(checkCommand({ name: 'mine', steps: Array(5).fill(allowed) })).toMatchObject({
      ok: false,
      list: expect.stringMatching(/too long together/),
    });
  });

  it('keeps the day when the list changes', () => {
    const due = newShow('tasks_due', { do: 'show', what: 'tasks_done', when: 'monday' });
    expect(due).toEqual({ do: 'show', what: 'tasks_due', when: 'monday' });
    expect(newShow('entries', newShow('waiting_on'))).toMatchObject({ when: 'today' });
  });
});

describe('stepText', () => {
  it('says each step in plain words', () => {
    expect(stepText({ do: 'done', words: 'ferns' })).toBe('Mark the task matching “ferns” done');
    expect(stepText({ do: 'open', page: 'settings:hub' }, () => 'Hub')).toBe('Open Hub');
    expect(stepText({ do: 'add_task', title: 'Pack', due: 'monday' })).toBe(
      'Add task “Pack”, due Monday',
    );
  });
});
