import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icon';
import { type PaletteItem, paletteItems } from './palette-items';

/**
 * Ctrl+K: type a page's name to open it, or words to search your entries
 * (docs/product/new-look.md §2). ↑ and ↓ choose, Enter opens, Esc closes.
 */
export function CommandPalette(props: {
  onPick: (item: PaletteItem) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const items = paletteItems(typed);
  const chosen = items[Math.min(active, items.length - 1)];

  useEffect(() => input.current?.focus(), []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      props.onClose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((n) => (Math.min(n, items.length - 1) + step + items.length) % items.length);
    } else if (event.key === 'Enter' && chosen) {
      event.preventDefault();
      props.onPick(chosen);
    }
  };

  return (
    // The backdrop closes on a click; the keyboard closes with Esc from the field.
    // biome-ignore lint/a11y/noStaticElementInteractions: a backdrop, not a control
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc in the field closes it
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/30 pt-24"
      onClick={props.onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search or open a page"
        className="h-fit w-[32rem] max-w-[90vw] overflow-hidden rounded-xl border border-line bg-surface-raised shadow-lg"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Icon name="search" size={18} />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={chosen ? `${listId}-${chosen.id}` : undefined}
            aria-label="Search or open a page"
            placeholder="Search or open a page…"
            className="flex-1 bg-transparent py-3 text-sm outline-none"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(0);
            }}
          />
        </div>
        <div id={listId} role="listbox" aria-label="Pages" className="max-h-80 overflow-y-auto p-1">
          {items.map((item) => (
            // The field keeps the keyboard (aria-activedescendant); a click picks a line too.
            // biome-ignore lint/a11y/useKeyWithClickEvents: ↑ ↓ Enter in the field
            <div
              key={item.id}
              id={`${listId}-${item.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={item === chosen}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm ${
                item === chosen ? 'bg-accent-soft text-accent' : ''
              }`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => props.onPick(item)}
            >
              {item.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
