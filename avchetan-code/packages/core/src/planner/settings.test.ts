import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteContext } from '../writes/actions';
import { PLAN_BREAK_PREFERENCE, planBreakChoices, planBreakLabel } from './settings';

describe('the break setting', () => {
  it('is 10 minutes until changed, and can be off', async () => {
    const { store } = await openTestStore();
    const write: WriteContext = { store, today: () => '2027-01-01', textSource: 'desktop_text' };
    expect(await PLAN_BREAK_PREFERENCE.load(store.db)).toBe(10);
    await runWrite(write, 'plan.setBreak', { minutes: 0 });
    expect(await PLAN_BREAK_PREFERENCE.load(store.db)).toBe(0);
    await expect(runWrite(write, 'plan.setBreak', { minutes: -5 })).rejects.toThrow();
  });

  it('lists a length only a newer version offers', () => {
    expect(planBreakChoices(45)).toEqual([0, 5, 10, 15, 20, 30, 45]);
    expect([0, 10].map(planBreakLabel)).toEqual(['No breaks', '10 min']);
  });
});
