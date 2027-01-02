import { loadMenuTab } from '../../services/menu-tabs';
import { groupTarget, type NavGroup } from './navigation';
import type { FrameProps } from './parts';

/** A click on a menu item. On the open tab it opens the page afresh: Today goes back to today. */
export function openGroup(group: NavGroup, { view, onOpen }: FrameProps): void {
  onOpen(groupTarget(group, view, loadMenuTab(group.id)));
}
