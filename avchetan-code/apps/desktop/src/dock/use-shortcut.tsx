import {
  type DockClipboard,
  loadShortcuts,
  matchShortcut,
  type ShortcutMatch,
  shortcutText,
} from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, type ReactNode, useEffect, useState } from 'react';
import { useServices } from '../services-context';

/**
 * A capture shortcut in the box (docs/product/teach-avchetan.md §2): the line saying what Enter
 * saves, and Esc to save the words as a normal entry instead. Dictated text and text with a
 * copy attached are always normal entries.
 */
export function useShortcut(
  draft: string,
  box: { spoken: boolean; clipboard: DockClipboard | null; locked: boolean },
) {
  const { store } = useServices();
  const shortcuts = useQuery({
    queryKey: ['recipes', 'shortcuts'],
    queryFn: () => loadShortcuts(store),
  });
  /** The text whose shortcut was turned down with Esc. */
  const [declined, setDeclined] = useState<string | null>(null);
  // An empty box, saved or cleared, starts over.
  useEffect(() => {
    if (!draft) setDeclined(null);
  }, [draft]);
  const plain = box.spoken || box.clipboard?.kind === 'attached' || declined === draft;
  const match = plain ? null : matchShortcut(draft, shortcuts.data ?? []);
  const shown = box.locked ? null : match;

  /** Esc turns the shortcut down. True when the key was used. */
  function onKeyDown(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape' || !shown) return false;
    event.preventDefault();
    event.stopPropagation();
    setDeclined(draft);
    return true;
  }

  const line: ReactNode = shown ? <ShortcutLine match={shown} /> : null;
  return { plain, onKeyDown, line };
}

function ShortcutLine({ match }: { match: ShortcutMatch }) {
  return (
    <div role="status" className="px-1 pt-1 text-xs">
      <p className="text-ink">{shortcutText(match)}</p>
      <p className="text-ink-muted">Your shortcut · Enter to save · Esc for a normal entry</p>
    </div>
  );
}
