import type { Theme } from '@avchetan/shared';
import type { ReactNode } from 'react';
import { useShownTheme } from '../queries/appearance';
import { panelClass } from './ui';

/**
 * How Today's entries are drawn in the theme you see (docs/product/new-look.md §1): a list, a
 * card each, a timeline or coloured tiles. Only the look changes; every entry and action stays.
 */

export type EntryLook = Theme['pages']['today'];

/** The list around the entries. */
const LIST_CLASS: Record<EntryLook, string> = {
  list: panelClass,
  cards: 'flex flex-col gap-3',
  // The line runs down between the time and the text, through each entry's dot.
  timeline:
    'relative flex flex-col before:absolute before:inset-y-2 before:left-[5.6875rem] before:w-0.5 before:bg-line',
  tiles:
    'grid grid-cols-[repeat(auto-fill,minmax(24rem,1fr))] gap-3 [&>li:nth-child(4n+1)]:bg-tile-1 [&>li:nth-child(4n+2)]:bg-tile-2 [&>li:nth-child(4n+3)]:bg-tile-3 [&>li:nth-child(4n+4)]:bg-tile-4',
};

/** One entry inside it. */
export const ENTRY_CLASS: Record<EntryLook, string> = {
  list: 'gap-3 px-4 py-3',
  cards: 'panel gap-3 p-panel',
  timeline:
    'relative gap-6 px-4 py-3 before:absolute before:top-[1.1rem] before:left-[5.4375rem] before:size-2.5 before:rounded-full before:bg-accent before:ring-4 before:ring-surface',
  tiles: 'gap-3 rounded-[var(--radius-panel)] p-panel',
};

export function useEntryLook(): EntryLook {
  return useShownTheme().theme?.pages.today ?? 'list';
}

export function DayEntries({ look, children }: { look: EntryLook; children: ReactNode }) {
  return <ul className={LIST_CLASS[look]}>{children}</ul>;
}
