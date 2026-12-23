import { loadTimeZone } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { systemTimeZone, type TimeZone } from '@avchetan/shared';

/**
 * The zone this phone counts days in: the one chosen in More → Time zone, or Android's
 * (docs/product/screen-time.md#8-the-phones-time-zone-setting-q30). Screens and capture read it
 * at once, so the choice is kept in memory: read when the store opens and after every change.
 */
let chosen: string | null = null;

export function appTimeZone(): TimeZone {
  return chosen ?? systemTimeZone();
}

export async function refreshTimeZone(store: ClientStore): Promise<void> {
  chosen = await loadTimeZone(store);
}
