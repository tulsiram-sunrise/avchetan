import { describe, expect, it } from 'vitest';
import type { CommandContext } from './typed-command';
import { confirmKey, readTyped } from './typed-command';

const recipe = (name: string, fields = {}) => ({
  id: name,
  kind: 'command',
  name,
  enabled: true,
  body: { steps: [{ do: 'log', text: 'Tea' }] },
  ...fields,
});
const context = (recipes: unknown[], fields: Partial<CommandContext> = {}) =>
  ({
    deps: { words: { device: 'PC' }, write: {} },
    aliases: {},
    openTasks: [],
    recipes,
    locked: false,
    ...fields,
  }) as unknown as CommandContext;
const listed = (draft: string, from: CommandContext) =>
  readTyped(draft, from)?.suggestions.map((row) => row.name);

describe('readTyped', () => {
  it('lists the user’s commands while a name is typed, and stops once it is whole', () => {
    const mine = context([recipe('leave'), recipe('gym', { kind: 'shortcut' })]);
    expect(listed('/lea', mine)?.[0]).toBe('leave');
    expect(listed('/gy', mine)).not.toContain('gym');
    expect(readTyped('/leave', mine)).toMatchObject({
      taught: true,
      suggestions: [],
      plan: { kind: 'run', label: 'Log “Tea”' },
    });
    expect(readTyped('leave', mine)).toBeNull();
  });

  it('lists none that are turned off, or any while locked', () => {
    expect(listed('/', context([recipe('leave', { enabled: false })]))).not.toContain('leave');
    const locked = context([recipe('leave')], { locked: true });
    expect(listed('/lea', locked)).not.toContain('leave');
    // Typed in full it is still known, so it runs after the unlock and never goes to the AI.
    expect(readTyped('/leave', locked)?.taught).toBe(true);
  });
});

describe('confirmKey', () => {
  const run = (...steps: string[]) => ({
    label: 'x',
    run: async () => ({ message: '', undo: null }),
    steps: steps.map((text) => ({ text, changes: true })),
  });

  it('holds for the same text and steps only', () => {
    const shown = confirmKey('/leave', 0, run('Done: Plants', 'Log “x”'));
    expect(confirmKey('/leave ', 0, run('Done: Plants', 'Log “x”'))).toBe(shown);
    expect(confirmKey('/leave', 1, run('Done: Plants', 'Log “x”'))).not.toBe(shown);
    expect(confirmKey('/leave', 0, run('Done: Ferns', 'Log “x”'))).not.toBe(shown);
  });
});
