import type { MainView } from '../../native/events';
import { Icon } from './icon';
import { groupOf, NAV_GROUPS, type NavGroup, SETTINGS_ITEM } from './navigation';
import { ACTIVE, type FrameProps, GroupTabs, PageArea, SearchBox, TopBar } from './parts';

/** A group opens on its first page; inside the group already, it stays where it is. */
function openGroup(group: NavGroup, view: MainView, onOpen: (view: MainView) => void) {
  if (groupOf(view) === group) return;
  onOpen(group.items[0]?.view ?? 'timeline');
}

/** Focus's and Bento's frame: the groups as icons, the page's name and search on top. */
export function IconRail(props: FrameProps) {
  const current = groupOf(props.view);
  const railButton = (active: boolean) =>
    `flex size-10 items-center justify-center rounded-lg ${
      active ? ACTIVE : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
    }`;
  return (
    <div className="flex h-screen">
      <nav
        aria-label="Sections"
        className="flex w-16 flex-col items-center gap-1 border-r border-line py-3"
      >
        <span
          aria-hidden="true"
          className="mb-3 flex size-8 items-center justify-center rounded-lg bg-accent font-heading font-bold text-on-accent"
        >
          A
        </span>
        {NAV_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            aria-label={group.label}
            title={group.label}
            aria-current={current === group ? 'page' : undefined}
            className={railButton(current === group)}
            onClick={() => openGroup(group, props.view, props.onOpen)}
          >
            <Icon name={group.icon} size={20} />
          </button>
        ))}
        <span className="flex-1" />
        <button
          type="button"
          aria-label={SETTINGS_ITEM.label}
          title={SETTINGS_ITEM.label}
          aria-current={props.view === 'settings' ? 'page' : undefined}
          className={railButton(props.view === 'settings')}
          onClick={() => props.onOpen('settings')}
        >
          <Icon name="gear" size={20} />
        </button>
        <button
          type="button"
          aria-label="Keys"
          title="Keys (?)"
          aria-keyshortcuts="?"
          className={railButton(false)}
          onClick={props.onKeys}
        >
          <Icon name="keyboard" size={20} />
        </button>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar view={props.view} onOpen={props.onOpen} onPalette={props.onPalette} />
        <PageArea>{props.children}</PageArea>
      </div>
    </div>
  );
}

/** Journal's frame: the groups as tabs across the top, the group's pages under them. */
export function TopTabs(props: FrameProps) {
  const current = groupOf(props.view);
  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-col gap-2 border-b border-line px-6 pt-3 pb-2">
        <div className="flex items-center gap-6">
          <p className="font-heading text-lg italic">Avchetan</p>
          <nav aria-label="Sections" className="flex gap-1">
            {NAV_GROUPS.map((group) => (
              <button
                key={group.id}
                type="button"
                aria-current={current === group ? 'page' : undefined}
                className={`rounded-lg px-3 py-1 text-sm ${
                  current === group ? ACTIVE : 'text-ink-muted hover:text-ink'
                }`}
                onClick={() => openGroup(group, props.view, props.onOpen)}
              >
                {group.label}
              </button>
            ))}
          </nav>
          <span className="flex-1" />
          <SearchBox onPalette={props.onPalette} compact />
          <button
            type="button"
            aria-label={SETTINGS_ITEM.label}
            title={SETTINGS_ITEM.label}
            aria-current={props.view === 'settings' ? 'page' : undefined}
            className={`rounded-lg p-1.5 ${props.view === 'settings' ? ACTIVE : 'text-ink-muted hover:text-ink'}`}
            onClick={() => props.onOpen('settings')}
          >
            <Icon name="gear" size={20} />
          </button>
          <button
            type="button"
            aria-label="Keys"
            title="Keys (?)"
            aria-keyshortcuts="?"
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink"
            onClick={props.onKeys}
          >
            <Icon name="keyboard" size={20} />
          </button>
        </div>
        <GroupTabs view={props.view} onOpen={props.onOpen} />
      </header>
      <PageArea>{props.children}</PageArea>
    </div>
  );
}
