import { formatLocalDate, type LocalDate, localDate, type TimeZone } from '@avchetan/shared';
import type { UsageGap } from './usage';

/**
 * *The phone didn't record from 2 to 9 March*, on the days it is about; null on any other. Android
 * keeps about a week of events, so a phone that didn't run Avchetan for longer has lost some.
 */
export function usageGapText(
  gap: UsageGap | null,
  day: LocalDate,
  timeZone: TimeZone,
): string | null {
  if (!gap) return null;
  const from = localDate(new Date(gap.fromMs).toISOString(), timeZone);
  const to = localDate(new Date(gap.toMs).toISOString(), timeZone);
  if (day < from || day > to) return null;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const start = formatLocalDate(from, sameMonth ? { day: 'numeric' } : DAY_MONTH);
  return `The phone didn't record from ${start} to ${formatLocalDate(to, DAY_MONTH)}.`;
}

const DAY_MONTH = { day: 'numeric', month: 'long' } as const;
