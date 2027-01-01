import { addDays, type LocalMonth, monthOf, shiftMonth } from '@avchetan/shared';
import { useEffect, useRef, useState } from 'react';
import { useToday } from '../queries/days';
import { useAppEvent } from '../use-app-event';
import { ConflictNotices } from './conflict-notices';
import { DayPanel } from './day-panel';
import { MonthCalendar, WeekStrip } from './days-calendar';
import { isTyping } from './keys';
import { NewVersionLine } from './new-version';
import { RecoveryKeyBanner } from './recovery-key';
import { ScreenTimeOffer } from './screen-time-offer';
import { SyncWarningBanner } from './sync-warning-banner';

/**
 * One day at a time under a pinned week strip; the month drops down from it
 * (docs/product/days-view.md). Opens on today; ← and → move a day, Page Up and Page Down a
 * month, T goes back to today, M opens or closes the month, Esc closes it.
 */
export function DaysPage(props: {
  requestedDay?: string | null;
  /** An entry to bring into view on the requested day (opened from search). */
  requestedEntry?: string | null;
  /** Opens a tag's page (from a chip under an entry). */
  onOpenTag?: (path: string) => void;
  /** Opens *Plan my day* for a day. */
  onPlan: (day: string, replan: boolean) => void;
}) {
  const today = useToday();
  const [day, setDay] = useState(props.requestedDay ?? today);
  const [month, setMonth] = useState<LocalMonth>(monthOf(props.requestedDay ?? today));
  const [monthOpen, setMonthOpen] = useState(false);

  const select = (next: string) => {
    setDay(next);
    setMonth(monthOf(next));
  };
  const toggleMonth = () => {
    // Opens on the selected day's month, wherever it was left.
    if (!monthOpen) setMonth(monthOf(day));
    setMonthOpen(!monthOpen);
  };

  // A brief notification opens its day.
  useAppEvent('main:navigate', (payload) => {
    if (payload.view === 'timeline' && payload.day) select(payload.day);
  });

  // The listener is added once; it reads the latest day and month through this ref.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (event: KeyboardEvent) => {
    // Typing in a field must not move the day.
    if (isTyping(event.target)) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Escape' && monthOpen) {
      event.preventDefault();
      setMonthOpen(false);
      return;
    }
    if (event.key === 'm' || event.key === 'M') {
      event.preventDefault();
      toggleMonth();
      return;
    }
    const next = dayForKey(event.key, day, today);
    if (!next) return;
    event.preventDefault();
    select(next);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex flex-col">
      {/* Pinned to the top of the page's scroll area (main has p-6): the week never scrolls away. */}
      <div className="sticky -top-6 z-10 -mx-6 -mt-6 mb-4 border-b border-line bg-surface px-6 pt-6 pb-3">
        <WeekStrip
          day={day}
          today={today}
          monthOpen={monthOpen}
          onToggleMonth={toggleMonth}
          onDay={select}
        />
        {monthOpen ? (
          <>
            {/* A click outside closes the month. */}
            <button
              type="button"
              aria-label="Close the month"
              tabIndex={-1}
              className="fixed inset-0 z-0 cursor-default"
              onClick={() => setMonthOpen(false)}
            />
            <div className="absolute left-6 z-10 mt-2 w-80 rounded-xl border border-line bg-surface-raised p-3 shadow-lg">
              <MonthCalendar
                month={month}
                day={day}
                today={today}
                onMonth={setMonth}
                onDay={(next) => {
                  select(next);
                  setMonthOpen(false);
                }}
              />
            </div>
          </>
        ) : null}
      </div>
      <NewVersionLine />
      <SyncWarningBanner />
      <RecoveryKeyBanner />
      <ScreenTimeOffer />
      <ConflictNotices />
      <DayPanel
        day={day}
        today={today}
        onToday={() => select(today)}
        entryInView={day === props.requestedDay ? (props.requestedEntry ?? null) : null}
        onOpenTag={props.onOpenTag}
        onPlan={(replan = false) => props.onPlan(day, replan)}
      />
    </div>
  );
}

function dayForKey(key: string, day: string, today: string): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1);
    case 'ArrowRight':
      return addDays(day, 1);
    case 'PageUp':
      return shiftMonth(day, -1);
    case 'PageDown':
      return shiftMonth(day, 1);
    case 't':
    case 'T':
      return today;
    default:
      return null;
  }
}
