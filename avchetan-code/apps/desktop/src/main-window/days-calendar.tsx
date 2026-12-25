import { calendarDots } from '@avchetan/core';
import type { Category, MonthDay } from '@avchetan/db/sqlite';
import {
  addDays,
  addMonths,
  type ColorScheme,
  formatLocalDate,
  type LocalMonth,
  monthOf,
  monthWeeks,
  weekOf,
} from '@avchetan/shared';
import { useMemo } from 'react';
import { useColorScheme } from '../queries/appearance';
import { useMonthDots, useResolvedCategories } from '../queries/days';

/** The Days page's week strip and month calendar. */

/** The selected day's week, with the month and year that open the whole month. */
export function WeekStrip(props: {
  day: string;
  today: string;
  monthOpen: boolean;
  onToggleMonth: () => void;
  onDay: (day: string) => void;
}) {
  const week = useMemo(() => weekOf(props.day), [props.day]);
  const first = week[0] ?? props.day;
  const last = week[6] ?? props.day;
  // A week can cross two months.
  const firstDots = useMonthDots(monthOf(first));
  const lastDots = useMonthDots(monthOf(last));
  const categories = useResolvedCategories();
  const scheme = useColorScheme();
  const dotsOf = (date: string) =>
    (monthOf(date) === monthOf(first) ? firstDots : lastDots).data?.get(date);

  return (
    <section aria-label="Week" className="relative z-10 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={props.monthOpen}
          title="Show the whole month (M)"
          className="rounded-lg px-2 py-1 font-medium hover:bg-surface-raised"
          onClick={props.onToggleMonth}
        >
          {formatLocalDate(`${monthOf(props.day)}-01`, { month: 'long', year: 'numeric' })}{' '}
          <span aria-hidden="true">{props.monthOpen ? '▴' : '▾'}</span>
        </button>
        <span className="flex-1" />
        <button
          type="button"
          aria-label="Previous week"
          className="rounded-lg px-2 py-1 hover:bg-surface-raised"
          onClick={() => props.onDay(addDays(props.day, -7))}
        >
          ‹
        </button>
        <button
          type="button"
          aria-label="Next week"
          className="rounded-lg px-2 py-1 hover:bg-surface-raised"
          onClick={() => props.onDay(addDays(props.day, 7))}
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {week.map((date) => (
          <div key={date} className="flex flex-col items-center">
            <span className="text-xs text-ink-muted">
              {formatLocalDate(date, { weekday: 'short' })}
            </span>
            <CalendarDay
              date={date}
              inMonth
              selected={date === props.day}
              isToday={date === props.today}
              dots={dotsOf(date)}
              categories={categories.data}
              scheme={scheme}
              onSelect={() => props.onDay(date)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

export function MonthCalendar(props: {
  month: LocalMonth;
  day: string;
  today: string;
  onMonth: (month: LocalMonth) => void;
  onDay: (day: string) => void;
}) {
  const dots = useMonthDots(props.month);
  const categories = useResolvedCategories();
  const scheme = useColorScheme();
  const weeks = useMemo(() => monthWeeks(props.month), [props.month]);
  const weekdays = weekOf(weeks[0]?.[0] ?? `${props.month}-01`);

  return (
    <section aria-label="Calendar" className="w-full">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          className="rounded-lg px-2 py-1 hover:bg-surface-raised"
          onClick={() => props.onMonth(addMonths(props.month, -1))}
        >
          ‹
        </button>
        <h2 className="font-medium">
          {formatLocalDate(`${props.month}-01`, { month: 'long', year: 'numeric' })}
        </h2>
        <button
          type="button"
          aria-label="Next month"
          className="rounded-lg px-2 py-1 hover:bg-surface-raised"
          onClick={() => props.onMonth(addMonths(props.month, 1))}
        >
          ›
        </button>
      </div>
      <table className="w-full table-fixed border-collapse text-center text-sm">
        <thead>
          <tr>
            {weekdays.map((date) => (
              <th key={date} scope="col" className="pb-1 text-xs font-normal text-ink-muted">
                {formatLocalDate(date, { weekday: 'narrow' })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((date) => (
                <td key={date} className="p-0.5">
                  <CalendarDay
                    date={date}
                    inMonth={monthOf(date) === props.month}
                    selected={date === props.day}
                    isToday={date === props.today}
                    dots={dots.data?.get(date)}
                    categories={categories.data}
                    scheme={scheme}
                    onSelect={() => props.onDay(date)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CalendarDay(props: {
  date: string;
  inMonth: boolean;
  selected: boolean;
  isToday: boolean;
  dots: MonthDay | undefined;
  categories: Map<string, Category> | undefined;
  scheme: ColorScheme;
  onSelect: () => void;
}) {
  const colors = calendarDots(props.dots, props.categories, props.scheme);
  const label = formatLocalDate(props.date, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={props.selected}
      aria-current={props.isToday ? 'date' : undefined}
      className={`group flex h-12 w-full flex-col items-center justify-center gap-1 rounded-lg ${
        props.inMonth || props.selected ? '' : 'text-ink-muted opacity-60'
      }`}
      onClick={props.onSelect}
    >
      {/* Only the number is highlighted, so the dots below keep their colours readable. */}
      <span
        className={`flex h-8 w-8 items-center justify-center rounded-full font-numbers tabular-nums leading-none ${
          props.selected
            ? 'bg-accent font-semibold text-on-accent'
            : props.isToday
              ? 'font-semibold text-accent ring-1 ring-accent'
              : 'group-hover:bg-surface-raised'
        }`}
      >
        {Number(props.date.slice(8, 10))}
      </span>
      <span className="flex h-1.5 gap-0.5" aria-hidden="true">
        {colors.map((dot) => (
          <span
            key={dot.key}
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: dot.color }}
          />
        ))}
      </span>
    </button>
  );
}
