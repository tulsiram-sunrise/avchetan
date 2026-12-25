import { useShownTheme } from '../queries/appearance';

/**
 * The day in four numbers, above everything else, for the themes that show one (Focus, Bento;
 * docs/product/new-look.md §1). The same numbers are in the brief's line in every theme.
 */

const TILES = ['bg-tile-1', 'bg-tile-2', 'bg-tile-3', 'bg-tile-4'] as const;

export function SummaryRow(props: {
  entries: number;
  activities: number;
  doneTasks: number;
  dueTasks: number;
}) {
  const shown = useShownTheme().theme?.pages.summaryRow ?? false;
  if (!shown) return null;
  const numbers = [
    ['Entries', props.entries],
    ['Activities', props.activities],
    ['Tasks done', props.doneTasks],
    ['Still due', props.dueTasks],
  ] as const;
  return (
    <ul aria-label="The day in numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {numbers.map(([label, value], i) => (
        // A theme without tiles gets its own panel colour here.
        <li key={label} className={`panel flex flex-col gap-0.5 p-panel ${TILES[i]}`}>
          <span className="font-numbers text-2xl font-semibold tabular-nums">{value}</span>
          <span className="text-xs text-ink-muted">{label}</span>
        </li>
      ))}
    </ul>
  );
}
