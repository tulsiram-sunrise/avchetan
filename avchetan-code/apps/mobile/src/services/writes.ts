import type { WriteContext } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { localDate } from '@avchetan/shared';
import { appTimeZone } from './time-zone';

/** What core's shared writes need from this phone. */
export function writeContext(store: ClientStore): WriteContext {
  return {
    store,
    today: () => localDate(store.clock.now(), appTimeZone()),
    textSource: 'mobile_text',
  };
}
