import { localDate } from '@avchetan/shared';
import { loadSyncStatus } from '@avchetan/sync';
import { router } from 'expo-router';
import type { AppServices } from '../app-services';
import { refreshAll } from '../query-client';
import { lockNow } from './app-lock';
import { scheduleBriefReminder } from './brief-reminder';
import type { PhoneCommandDeps } from './command-plan';
import { scheduleNotifications } from './notifications';
import { openPlace, openPlanDay } from './open-places';
import { appTimeZone } from './time-zone';
import { writeContext } from './writes';

/** What commands need from this phone: core's shared ones and the ones you taught. */
export function phoneCommandDeps(services: AppServices): PhoneCommandDeps {
  const { store, sync, brief, undo, extraction } = services;
  return {
    write: writeContext(store),
    words: { device: 'phone', syncPlace: 'More → Sync' },
    today: () => localDate(store.clock.now(), appTimeZone()),
    makeBrief: (day) => brief.makeNow(day),
    async syncNow() {
      await sync.syncNow();
      return (await loadSyncStatus(store)).state;
    },
    openDays: async () => {
      router.navigate('/');
    },
    openPlan: openPlanDay,
    openSearch: (text) => openPlace('search', text),
    changed() {
      refreshAll();
      sync.schedule();
      // A task done or reopened changes which reminders ring.
      void scheduleNotifications(store);
    },
    undo,
    timeZone: appTimeZone,
    // The capture box stays open: it shows nothing written before while locked.
    lockNow: async () =>
      lockNow() ? 'Locked' : 'The app lock is off. Turn it on in More → Settings → App lock',
    captured() {
      void extraction.wake();
      sync.schedule();
      // The day has an entry now, so it gets the evening reminder.
      void scheduleBriefReminder(store);
    },
  };
}
