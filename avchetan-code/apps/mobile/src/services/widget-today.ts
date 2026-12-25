import { addDays, type LocalDate, type TimeZone } from '@avchetan/shared';
import type { WidgetToday } from '../../modules/widget-look';

/**
 * The widget card's line (docs/product/android-widget.md): *6 entries · 1 task still due*.
 * "Still due" counts as Today's summary row does: tasks due that day and not done yet.
 */
export function widgetDayText(entries: number, stillDue: number): string {
  const parts = [
    entries === 0 ? 'No entries yet' : entries === 1 ? '1 entry' : `${entries} entries`,
  ];
  if (stillDue > 0) parts.push(stillDue === 1 ? '1 task still due' : `${stillDue} tasks still due`);
  return parts.join(' · ');
}

/**
 * What the widget keeps: today's line, and the next day's (no entries yet, its own tasks due),
 * so after midnight it shows the right day before the app has run again.
 */
export function widgetToday(input: {
  today: LocalDate;
  zone: TimeZone;
  entries: number;
  stillDue: number;
  stillDueNext: number;
}): WidgetToday {
  return {
    today_date: input.today,
    today_text: widgetDayText(input.entries, input.stillDue),
    next_date: addDays(input.today, 1),
    next_text: widgetDayText(0, input.stillDueNext),
    today_zone: input.zone,
  };
}
