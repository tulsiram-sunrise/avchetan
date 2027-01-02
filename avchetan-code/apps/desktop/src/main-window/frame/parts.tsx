import type { ReactNode } from 'react';
import type { MainView } from '../../native/events';
import { useShownTheme } from '../../queries/appearance';
import { QuietButton } from '../ui';
import { Icon } from './icon';
import { groupOf } from './navigation';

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

/** The open menu item's name, *Plan my day* beside Plan's, and its pages as tabs. */
function GroupHeader({ view, onOpen }: Pick<FrameProps, 'view' | 'onOpen'>) {
  const group = groupOf(view);
  // One page has its own heading, and so does a page that isn't a tab (*Plan my day*).
  if (!group || group.items.length < 2 || !group.items.some((item) => item.view === view)) {
    return null;
  }
  return (
    <header className="mb-5 flex max-w-3xl flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{group.label}</h1>
        {group.id === 'plan' ? (
          <QuietButton onClick={() => onOpen('plan-day')}>Plan my day</QuietButton>
        ) : null}
      </div>
      <nav aria-label={`${group.label} pages`} className="flex gap-1 border-b border-line">
        {group.items.map((item) => (
          <button
            key={item.view}
            type="button"
            aria-current={view === item.view ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${
              view === item.view
                ? 'border-accent font-medium text-accent'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
            onClick={() => onOpen(item.view)}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

/** The page under its tabs; a theme with a reading column keeps it to a comfortable line length. */
export function PageArea({ view, onOpen, children }: FrameProps) {
  const reading = useShownTheme().theme?.pages.column === 'reading';
  return (
    <main className="min-w-0 flex-1 overflow-y-auto p-6">
      <div className={reading ? 'mx-auto w-full max-w-2xl' : 'contents'}>
        <GroupHeader view={view} onOpen={onOpen} />
        {children}
      </div>
    </main>
  );
}

export { ACTIVE };
