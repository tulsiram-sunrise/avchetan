import { describe, expect, it } from 'vitest';
import { confirmKey } from './confirm';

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
