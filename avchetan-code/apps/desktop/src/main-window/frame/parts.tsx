import type { ReactNode } from 'react';
import type { MainView } from '../../native/events';
import { useShownTheme } from '../../queries/appearance';
import { Icon } from './icon';
import { groupOf, type NavItem } from './navigation';

/** What every layout gets from the main window (docs/product/new-look.md §1). */
export type FrameProps = {
  view: MainView;
  onOpen: (view: MainView) => void;
  /** Opens the search and page palette (Ctrl+K). */
  onPalette: () => void;
  onKeys: () => void;
  children: ReactNode;
};

const ACTIVE = 'bg-accent-soft font-medium text-accent';

export function Brand() {
  return <p className="px-2 pb-3 font-heading font-semibold">Avchetan</p>;
}

/** Looks like a search field; opens the palette, where you type. */
export function SearchBox({
  onPalette,
  compact = false,
}: {
  onPalette: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-keyshortcuts="Control+K"
      aria-label="Search or open a page"
      className={`flex items-center gap-2 rounded-lg border border-line bg-surface-raised px-2 py-1.5 text-left text-sm text-ink-muted hover:text-ink ${
        compact ? 'w-64' : 'w-full'
      }`}
      onClick={onPalette}
    >
      <Icon name="search" size={16} />
      <span className="flex-1 truncate">{compact ? 'Search or open a page' : 'Search'}</span>
      <kbd className="font-numbers text-xs">Ctrl K</kbd>
    </button>
  );
}

/** A menu entry in a sidebar: the page's name, with its icon when the layout shows icons. */
export function NavButton(props: {
  item: NavItem;
  view: MainView;
  onOpen: (view: MainView) => void;
  icons?: boolean;
}) {
  const active = props.view === props.item.view;
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm ${
        active ? ACTIVE : 'hover:bg-surface-raised'
      }`}
      onClick={() => props.onOpen(props.item.view)}
    >
      {props.icons ? <Icon name={props.item.icon} /> : null}
      <span className="flex-1">{props.item.label}</span>
    </button>
  );
}

export function KeysButton({ onKeys }: { onKeys: () => void }) {
  return (
    <button
      type="button"
      aria-keyshortcuts="?"
      className="rounded-lg px-2 py-1.5 text-left text-xs text-ink-muted hover:bg-surface-raised"
      onClick={onKeys}
    >
      Keys <kbd className="font-mono">?</kbd>
    </button>
  );
}

/** The pages of the open group (Plan: Tasks, Routines), for the layouts without a full menu. */
export function GroupTabs({ view, onOpen }: { view: MainView; onOpen: (view: MainView) => void }) {
  const group = groupOf(view);
  if (!group || group.items.length < 2) return null;
  return (
    <nav aria-label={group.label} className="flex gap-1">
      {group.items.map((item) => (
        <button
          key={item.view}
          type="button"
          aria-current={view === item.view ? 'page' : undefined}
          className={`rounded-lg px-2.5 py-1 text-sm ${
            view === item.view ? ACTIVE : 'text-ink-muted hover:text-ink'
          }`}
          onClick={() => onOpen(item.view)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}

/** The open group's pages and the search box, above the page (which has its own heading). */
export function TopBar(props: {
  view: MainView;
  onOpen: (view: MainView) => void;
  onPalette: () => void;
}) {
  return (
    <header className="flex items-center gap-4 border-b border-line px-6 py-2.5">
      <GroupTabs view={props.view} onOpen={props.onOpen} />
      <span className="flex-1" />
      <SearchBox onPalette={props.onPalette} compact />
    </header>
  );
}

/** The page; a theme with a reading column keeps it to a comfortable line length. */
export function PageArea({ children }: { children: ReactNode }) {
  const reading = useShownTheme().theme?.pages.column === 'reading';
  return (
    <main className="min-w-0 flex-1 overflow-y-auto p-6">
      <div className={reading ? 'mx-auto w-full max-w-2xl' : 'contents'}>{children}</div>
    </main>
  );
}

export { ACTIVE };
