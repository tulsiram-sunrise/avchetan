import { createLogger } from '@avchetan/shared';
import type { MainView } from '../native/events';

const log = createLogger('menu');

/**
 * The tab last used in each menu item (docs/product/simpler-v0.13.0.md §1), in localStorage like
 * the Settings tab: a convenience, so a failure falls back to the item's first tab.
 */
const keyOf = (groupId: string) => `menu.tab.${groupId}`;

export function loadMenuTab(groupId: string): string | null {
  try {
    return localStorage.getItem(keyOf(groupId));
  } catch {
    log.debug('could not read the last tab');
    return null;
  }
}

export function saveMenuTab(groupId: string, view: MainView): void {
  try {
    localStorage.setItem(keyOf(groupId), view);
  } catch {
    log.debug('could not remember the last tab');
  }
}
