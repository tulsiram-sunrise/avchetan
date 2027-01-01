import { openPlanPage } from '@avchetan/core';
import { describe, expect, it } from 'vitest';
import { keepPlanPage, takeKeptPlanPage, takePlanWords, usePlanWords } from './plan-page';

const DAY = '2026-11-07';
const opened = { day: DAY, replan: false };

describe('Plan my day’s page', () => {
  it('comes back after the app lock, once, and only for the same day', () => {
    const page = openPlanPage(DAY);
    keepPlanPage(opened, page, true);
    expect(takeKeptPlanPage(opened)).toBe(page);
    expect(takeKeptPlanPage(opened)).toBeNull();
    keepPlanPage(opened, page, true);
    expect(takeKeptPlanPage({ ...opened, replan: true })).toBeNull();
  });

  it('starts over when it was left with Back', () => {
    keepPlanPage(opened, openPlanPage(DAY), false);
    expect(takeKeptPlanPage(opened)).toBeNull();
  });

  it('takes the words of /plan once', () => {
    usePlanWords.setState({ words: 'gym' });
    expect([takePlanWords(), takePlanWords()]).toEqual(['gym', null]);
  });
});
