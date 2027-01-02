import type { IconName } from '@avchetan/shared';
import { Fragment } from 'react';
import { Icon } from './icon';
import { groupOf, NAV_GROUPS, type NavGroup, SETTINGS_ITEM } from './navigation';
import { openGroup } from './open-group';
import { ACTIVE, Brand, type FrameProps, KeysButton, PageArea, SearchBox } from './parts';

/** Classic's frame: the menu as a list of names, no icons. */
export function FlatSidebar(props: FrameProps) {
  return <Sidebar {...props} width="w-48" />;
}

/** Calm's and Mica's frame: the menu with icons, and the open item's pages under it. */
export function GroupedSidebar(props: FrameProps) {
  return <Sidebar {...props} width="w-56" detailed />;
}

function Sidebar(props: FrameProps & { width: string; detailed?: boolean }) {
  const { width, detailed = false, ...frame } = props;
  const { view, onOpen } = frame;
  const open = groupOf(view);
  const icon = (name: IconName) => (detailed ? name : null);
  return (
    <div className="flex h-screen">
      <nav
        aria-label="Sections"
        className={`flex ${width} flex-col gap-1 border-r border-line p-3`}
      >
        <Brand />
        <div className="pb-2">
          <SearchBox onPalette={frame.onPalette} />
        </div>
        {NAV_GROUPS.map((group) => (
          <Fragment key={group.id}>
            <MenuButton
              label={group.label}
              icon={icon(group.icon)}
              active={group === open}
              onClick={() => openGroup(group, frame)}
            />
            {detailed && group === open ? <SubMenu group={group} {...frame} /> : null}
          </Fragment>
        ))}
        <span className="flex-1" />
        <MenuButton
          label={SETTINGS_ITEM.label}
          icon={icon(SETTINGS_ITEM.icon)}
          active={view === 'settings'}
          onClick={() => onOpen('settings')}
        />
        <KeysButton onKeys={frame.onKeys} />
      </nav>
      <PageArea {...frame} />
    </div>
  );
}

function MenuButton(props: {
  label: string;
  icon: IconName | null;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={props.active ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm ${
        props.active ? ACTIVE : 'hover:bg-surface-raised'
      }`}
      onClick={props.onClick}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      <span className="flex-1">{props.label}</span>
    </button>
  );
}

/** The open item's pages in the sidebar, as the tabs in the page. */
function SubMenu({ group, view, onOpen }: FrameProps & { group: NavGroup }) {
  if (group.items.length < 2) return null;
  return group.items.map((item) => (
    <button
      key={item.view}
      type="button"
      aria-current={view === item.view ? 'page' : undefined}
      className={`rounded-lg py-1 pr-2 pl-9 text-left text-sm ${
        view === item.view ? 'font-medium text-accent' : 'text-ink-muted hover:text-ink'
      }`}
      onClick={() => onOpen(item.view)}
    >
      {item.label}
    </button>
  ));
}
