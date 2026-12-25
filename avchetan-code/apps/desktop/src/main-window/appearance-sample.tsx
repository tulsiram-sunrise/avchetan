/**
 * A small made-up Today at the top of Settings → Appearance (docs/product/new-look.md §6): the
 * page around it already wears your theme, colours and density, so this shows them on the
 * things you'll see every day. Everything in it is invented; nothing here can be clicked.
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
  return (
    <section aria-label="Sample day" className="panel flex flex-col gap-3 p-panel">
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
          <li key={time} className="flex items-center gap-3 rounded-lg bg-surface-subtle px-3 py-2">
            <span className="font-numbers text-sm text-ink-muted tabular-nums">{time}</span>
            <span className="min-w-0 flex-1 text-sm">{text}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
              {tag}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 text-sm">
        <span aria-hidden="true" className="size-4 rounded border border-line bg-surface-raised" />
        <span className="flex-1">Buy bread on the way home</span>
        <span className="text-xs text-warn">Due today</span>
        <span className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent">Done</span>
      </div>
    </section>
  );
}
