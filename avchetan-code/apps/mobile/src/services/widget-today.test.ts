import { describe, expect, it } from 'vitest';
import { widgetDayText, widgetToday } from './widget-today';

describe('the widget card line', () => {
  it('counts entries and tasks still due, in words', () => {
    expect(widgetDayText(6, 1)).toBe('6 entries · 1 task still due');
    expect(widgetDayText(1, 3)).toBe('1 entry · 3 tasks still due');
    expect(widgetDayText(2, 0)).toBe('2 entries');
    expect(widgetDayText(0, 0)).toBe('No entries yet');
  });

  it("keeps the next day's line for after midnight, with no entries yet", () => {
    expect(
      widgetToday({
        today: '2026-12-31',
        zone: 'Asia/Kolkata',
        entries: 4,
        stillDue: 2,
        stillDueNext: 1,
      }),
    ).toEqual({
      today_date: '2026-12-31',
      today_text: '4 entries · 2 tasks still due',
      next_date: '2027-01-01',
      next_text: 'No entries yet · 1 task still due',
      today_zone: 'Asia/Kolkata',
    });
  });
});
