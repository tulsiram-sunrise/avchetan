import { addDays } from '@avchetan/shared';
import { useState } from 'react';
import { useDayScreenTime, useToday } from '../queries/days';
import { ScreenTimeCard } from './screen-time-card';

/**
 * Insights → Screen time (docs/product/new-look.md §2): a day's Screen time card, open, with a
 * way back through earlier days. The same card stays on Today.
 */
export function ScreenTimePage() {
  const today = useToday();
  const [day, setDay] = useState(today);
  const screen = useDayScreenTime(day).data;
  const empty = screen ? screen.totalSec === 0 && screen.focusBlocks.length === 0 : false;
  const step =
    'rounded-lg border border-line px-2.5 py-1 text-sm hover:bg-surface-raised disabled:opacity-40';

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Screen time</h1>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Previous day"
          className={step}
          onClick={() => setDay(addDays(day, -1))}
        >
          ←
        </button>
        <input
          type="date"
          aria-label="Day"
          className="rounded-lg border border-line bg-surface-raised px-2 py-1 text-sm"
          value={day}
          max={today}
          onChange={(event) => {
            const picked = event.target.value;
            // Dates as YYYY-MM-DD compare as text (Math.min needs numbers); never after today.
            // biome-ignore lint/complexity/useMathMinMax: these are date strings
            if (picked) setDay(picked > today ? today : picked);
          }}
        />
        <button
          type="button"
          aria-label="Next day"
          className={step}
          disabled={day >= today}
          onClick={() => setDay(addDays(day, 1))}
        >
          →
        </button>
        {day !== today ? (
          <button type="button" className={step} onClick={() => setDay(today)}>
            Today
          </button>
        ) : null}
      </div>
      {empty ? (
        <p className="text-sm text-ink-muted">
          {day === today ? 'Nothing recorded yet today.' : 'Nothing was recorded on this day.'}
        </p>
      ) : null}
      <ScreenTimeCard key={day} day={day} today={today} defaultOpen />
    </div>
  );
}
