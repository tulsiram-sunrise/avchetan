import { shownLayout } from '@avchetan/core';
import type { LayoutId } from '@avchetan/shared';
import type { ComponentType } from 'react';
import { useAppearance } from '../../queries/appearance';
import { IconRail, TopTabs } from './bars';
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
  const Frame = FRAMES[appearance ? shownLayout(appearance, 'pc') : 'flat-sidebar'];
  return <Frame {...props} />;
}
