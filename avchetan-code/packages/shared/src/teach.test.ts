import { describe, expect, it } from 'vitest';
import { teachReplySchema } from './teach';

const step = (over: object) => ({
  do: 'log',
  text: 'x',
  list: 'none',
  day: 'none',
  tag: '',
  ...over,
});
const command = (...steps: object[]) => ({
  kind: 'command',
  reason: '',
  name: 'mine',
  steps: steps.map(step),
  shortcut: null,
});
const ok = (reply: unknown) => teachReplySchema.safeParse(reply).success;

describe('a model’s answer to a wish', () => {
  it('takes steps from the list', () => {
    expect(
      ok(command({}, { do: 'add_task', day: 'monday' }, { do: 'show', list: 'entries' })),
    ).toBe(true);
  });

  it('refuses an unknown step, a bad day, and no or too many steps', () => {
    expect(ok(command({ do: 'send_email' }))).toBe(false);
    expect(ok(command({ do: 'add_task', day: 'next month' }))).toBe(false);
    expect(ok(command({ do: 'add_task', day: 'yesterday' }))).toBe(false);
    expect(ok(command({ do: 'show' }))).toBe(false);
    expect(ok(command())).toBe(false);
    expect(ok(command(...Array.from({ length: 9 }, () => ({}))))).toBe(false);
  });

  it('refuses a shortcut with no activity', () => {
    expect(ok({ ...command(), kind: 'shortcut' })).toBe(false);
    expect(ok({ ...command(), kind: 'none', reason: 'Avchetan can’t send email' })).toBe(true);
  });
});
