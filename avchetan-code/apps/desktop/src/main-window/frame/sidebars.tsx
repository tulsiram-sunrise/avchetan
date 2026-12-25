import { NAV_GROUPS, NAV_ITEMS, SETTINGS_ITEM } from './navigation';
import { Brand, type FrameProps, KeysButton, NavButton, PageArea, SearchBox } from './parts';

/** Classic's frame: every page in one list, no headings, no icons. */
export function FlatSidebar(props: FrameProps) {
  return (
    <div className="flex h-screen">
      <nav aria-label="Sections" className="flex w-48 flex-col gap-1 border-r border-line p-3">
        <Brand />
        <div className="pb-2">
          <SearchBox onPalette={props.onPalette} />
        </div>
        {NAV_ITEMS.filter((item) => item !== SETTINGS_ITEM).map((item) => (
          <NavButton key={item.view} item={item} view={props.view} onOpen={props.onOpen} />
        ))}
        <span className="flex-1" />
        <NavButton item={SETTINGS_ITEM} view={props.view} onOpen={props.onOpen} />
        <KeysButton onKeys={props.onKeys} />
      </nav>
      <PageArea>{props.children}</PageArea>
    </div>
  );
}

/** Calm's and Mica's frame: the groups under small headings, with icons. */
export function GroupedSidebar(props: FrameProps) {
  return (
    <div className="flex h-screen">
      <nav aria-label="Sections" className="flex w-56 flex-col gap-1 border-r border-line p-3">
        <Brand />
        <div className="pb-2">
          <SearchBox onPalette={props.onPalette} />
        </div>
        {NAV_GROUPS.map((group) => {
          const buttons = group.items.map((item) => (
            <NavButton key={item.view} item={item} view={props.view} onOpen={props.onOpen} icons />
          ));
          if (group.items.length < 2) return buttons;
          return (
            <div key={group.id} className="flex flex-col gap-1">
              <p className="px-2 pt-3 pb-1 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                {group.label}
              </p>
              {buttons}
            </div>
          );
        })}
        <span className="flex-1" />
        <NavButton item={SETTINGS_ITEM} view={props.view} onOpen={props.onOpen} icons />
        <KeysButton onKeys={props.onKeys} />
      </nav>
      <PageArea>{props.children}</PageArea>
    </div>
  );
}
