import { useEffect, useRef, useState } from 'react';

/**
 * A small made-up Today at the top of Settings → Appearance (docs/product/new-look.md §6): the
 * page around it already wears your theme, colours and density, so this shows them on the
 * things you'll see every day. Everything in it is invented; nothing here can be clicked. Once
 * it has scrolled away, a strip of it stays at the top while you go on choosing (colours, say).
 */

const NUMBERS = [
  ['Entries', 2, 'bg-tile-1'],
  ['Activities', 2, 'bg-tile-2'],
  ['Tasks done', 0, 'bg-tile-3'],
  ['Still due', 1, 'bg-tile-4'],
] as const;

const ENTRIES = [
  ['07:40', 'Walked to the park and back, about 40 minutes', 'walking'],
  ['12:15', 'Lunch with the book club, talked about the next read', 'friends'],
] as const;

export function AppearanceSample() {
  const card = useRef<HTMLElement>(null);
  const scrolledAway = useScrolledAway(card);
  return (
    <>
      <section ref={card} aria-label="Sample day" className="panel flex flex-col gap-3 p-panel">
        <p className="text-xs text-ink-muted">A sample day, to see your choices on</p>
        <h3 className="font-heading text-lg font-semibold">Tuesday, 14 March</h3>
        <ul aria-label="The sample day in numbers" className="grid grid-cols-4 gap-2">
          {NUMBERS.map(([label, value, tile]) => (
            <li key={label} className={`panel flex flex-col gap-0.5 px-3 py-2 ${tile}`}>
              <span className="font-numbers text-lg font-semibold tabular-nums">{value}</span>
              <span className="text-xs text-ink-muted">{label}</span>
            </li>
          ))}
        </ul>
        <ul aria-label="Sample entries" className="flex flex-col gap-2">
          {ENTRIES.map(([time, text, tag]) => (
            <li
              key={time}
              className="flex items-center gap-3 rounded-lg bg-surface-subtle px-3 py-2"
            >
              <span className="font-numbers text-sm text-ink-muted tabular-nums">{time}</span>
              <span className="min-w-0 flex-1 text-sm">{text}</span>
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                {tag}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 text-sm">
          <span
            aria-hidden="true"
            className="size-4 rounded border border-line bg-surface-raised"
          />
          <span className="flex-1">Buy bread on the way home</span>
          <span className="text-xs text-warn">Due today</span>
          <span className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent">Done</span>
        </div>
      </section>
      <SampleStrip shown={scrolledAway} />
    </>
  );
}

/** True once the element has scrolled up out of sight (not while it is still below). */
function useScrolledAway(element: React.RefObject<HTMLElement | null>): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setAway(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return away;
}

/**
 * The sample in one line: an entry with its tag, the accent button and the chart colours. It
 * hangs from a holder of no height, so the page doesn't jump when it shows.
 */
function SampleStrip({ shown }: { shown: boolean }) {
  const [time, text, tag] = ENTRIES[0];
  return (
    <div aria-hidden="true" className="sticky top-0 z-10 h-0">
      {shown ? (
        <div className="panel flex items-center gap-3 px-3 py-2 text-sm">
          <span className="font-numbers text-ink-muted tabular-nums">{time}</span>
          <span className="min-w-0 flex-1 truncate">{text}</span>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">{tag}</span>
          <span className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent">Done</span>
          <span className="flex items-end gap-0.5">
            <span className="h-4 w-1.5 rounded-sm bg-chart-1" />
            <span className="h-3 w-1.5 rounded-sm bg-chart-2" />
            <span className="h-2 w-1.5 rounded-sm bg-chart-3" />
          </span>
        </div>
      ) : null}
    </div>
  );
}
