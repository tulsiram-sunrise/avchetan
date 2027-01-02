import { shownLayout } from '@avchetan/core';
import type { LayoutId } from '@avchetan/shared';
import { type ComponentType, useEffect } from 'react';
import { useAppearance } from '../../queries/appearance';
import { saveMenuTab } from '../../services/menu-tabs';
import { IconRail, TopTabs } from './bars';
import { groupOf } from './navigation';
import type { FrameProps } from './parts';
import { FlatSidebar, GroupedSidebar } from './sidebars';

const FRAMES: Record<LayoutId, ComponentType<FrameProps>> = {
  'flat-sidebar': FlatSidebar,
  'grouped-sidebar': GroupedSidebar,
  'icon-rail': IconRail,
  'top-tabs': TopTabs,
};

/** The layout picked in Settings → Appearance, or the theme's own (new-look.md §1). */
export function MainFrame(props: FrameProps) {
  const appearance = useAppearance().data;
  const { view } = props;
  useEffect(() => {
    const group = groupOf(view);
    // *Plan my day* isn't a tab, so Plan doesn't open on it.
    if (group && view !== 'plan-day') saveMenuTab(group.id, view);
  }, [view]);
  const Frame = FRAMES[appearance ? shownLayout(appearance, 'pc') : 'flat-sidebar'];
  return <Frame {...props} />;
}
