import { describe, expect, it } from 'vitest';
import { dayWords, dueDate, showRange } from './days';

// 2026-12-30 is a Wednesday.
const today = '2026-12-30';

describe('due days', () => {
  it('reads a weekday as the next one, never today', () => {
    expect(dueDate('today', today)).toBe('2026-12-30');
    expect(dueDate('tomorrow', today)).toBe('2026-12-31');
    expect(dueDate('friday', today)).toBe('2027-01-01');
    expect(dueDate('wednesday', today)).toBe('2027-01-06');
  });
});

describe('days to show', () => {
  it('reads a weekday as the last one, never today', () => {
    expect(showRange('monday', today)).toEqual({ from: '2026-12-28', to: '2026-12-28' });
    expect(showRange('wednesday', today)).toEqual({ from: '2026-12-23', to: '2026-12-23' });
    expect(showRange('yesterday', today)).toEqual({ from: '2026-12-29', to: '2026-12-29' });
    expect(showRange('tomorrow', today)).toEqual({ from: '2026-12-31', to: '2026-12-31' });
  });

  it('counts today in the last 7 days', () => {
    expect(showRange('last_7_days', today)).toEqual({ from: '2026-12-24', to: '2026-12-30' });
    expect(dayWords('last_7_days')).toBe('in the last 7 days');
    expect(dayWords('monday')).toBe('on Monday');
  });
});
