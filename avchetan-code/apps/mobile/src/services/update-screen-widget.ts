import { appIconsQuery, dayScreenTimeQuery, screenGoalsQuery } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger, localDate, toAppError } from '@avchetan/shared';
import { setWidgetScreenTime } from '../../modules/widget-look';
import { loadAppLock } from './app-lock';
import { screenWidget, WIDGET_WHILE_LOCKED_SETTING } from './screen-widget';
import { appTimeZone } from './time-zone';

const log = createLogger('screen-widget');

async function readAndShow(store: ClientStore): Promise<void> {
  const zone = appTimeZone();
  const day = localDate(store.clock.now(), zone);
  const lock = await loadAppLock(store);
  const show = lock.enabled ? await WIDGET_WHILE_LOCKED_SETTING.load(store.db) : 'apps';
  const [data, icons, goals] = await Promise.all([
    dayScreenTimeQuery(store, day).queryFn(),
    appIconsQuery(store).queryFn(),
    screenGoalsQuery(store, day).queryFn(),
  ]);
  setWidgetScreenTime(screenWidget({ day, zone, show, data, icons, goals }));
}

let last: Promise<void> = Promise.resolve();

/**
 * Hands the widget today's screen time as it is in the database now, with or without a screen
 * open. One at a time, so an older read never replaces what a newer setting hides. It never
 * throws: the widget keeps what it had.
 */
export function updateScreenWidget(store: ClientStore): Promise<void> {
  last = last
    .then(() => readAndShow(store))
    .catch((error) => log.warn('could not update the widget', { code: toAppError(error).code }));
  return last;
}
