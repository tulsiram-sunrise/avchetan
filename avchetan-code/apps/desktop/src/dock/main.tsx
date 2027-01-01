import {
  recheckMovedDaysOnce,
  recheckOlderEntriesOnce,
  startScreenTimeFolding,
} from '@avchetan/core';
import { startRoutineDays } from '@avchetan/db/sqlite';
import { createLogger, localDate, toAppError } from '@avchetan/shared';
import { enable } from '@tauri-apps/plugin-autostart';
import type { AppServices } from '../app-services';
import { bootstrap } from '../bootstrap';
import { tauriActionBus } from '../native/action-bus';
import { emitAppEvent, onAppEvent } from '../native/events';
import { serveActions } from '../services/actions';
import { applySavedAppLock } from '../services/app-lock';
import { AUTOSTART_AVAILABLE, ensureAutostartDefault } from '../services/autostart';
import { startBackups } from '../services/data';
import { loadDraft } from '../services/draft';
import { announce } from '../services/extraction';
import { needsSetup } from '../services/first-run';
import { applySnapHotkey, DEFAULT_HOTKEY, savedHotkey } from '../services/hotkey';
import { pairOwnHubIfNeeded } from '../services/hub';
import { startNearby } from '../services/nearby';
import { startRecoveryKey } from '../services/recovery-key';
import { createReminderChecker, startReminders } from '../services/reminders';
import { startScreenTime } from '../services/screen-time';
import { useDockStore } from '../stores/dock-store';
import { DockApp } from './dock-app';
import { startTimerProbe } from './timer-probe';

const log = createLogger('dock');

/** A catch handler that logs the failure's code, never its message (it can hold user text). */
const failed =
  (message: string, level: 'warn' | 'error' = 'warn') =>
  (error: unknown) =>
    log[level](message, { code: toAppError(error).code });

/** Startup chores that must not delay the dock; each failure is logged and ignored. */
async function settleNativeState({ store, platform }: AppServices): Promise<void> {
  const chores: [string, () => Promise<unknown>][] = [
    [
      'start at login',
      // A development build would point Windows' start-up entry at its own exe (autostart.ts).
      async () => AUTOSTART_AVAILABLE && ensureAutostartDefault(store, { enable }),
    ],
    [
      'saved shortcuts',
      async () => {
        const shortcut = await savedHotkey(store);
        if (shortcut && shortcut !== DEFAULT_HOTKEY) await platform.shell.setHotkey(shortcut);
        // After the dock's, so a clash is reported against the clipboard one.
        const snap = await applySnapHotkey(store, platform.shell);
        if (snap.error) log.warn('clipboard shortcut unavailable', { code: snap.error });
      },
    ],
    [
      'first-run setup',
      async () => {
        if (await needsSetup(store, platform.hub)) await platform.shell.openMain('setup');
      },
    ],
    [
      'tray pending count',
      async () => platform.shell.setTrayPending(await store.queries.pendingCount(store.db)),
    ],
  ];
  await Promise.all(
    chores.map(async ([name, chore]) => {
      try {
        await chore();
      } catch (error) {
        log.warn('startup chore failed', { chore: name, code: toAppError(error).code });
      }
    }),
  );
}

void bootstrap(
  () => <DockApp />,
  async (services) => {
    // First, so neither window shows anything before the lock is known (app-lock.md).
    await applySavedAppLock(services.store, services.platform.lock).catch(
      failed('could not apply the app lock setting', 'error'),
    );
    useDockStore.getState().setDraft(await loadDraft(services.store));
    void settleNativeState(services);
    services.extraction.start();
    // Once after the v0.5.0 update: past entries with money or sleep are organized again.
    // After v0.12.0, also those the old date check put on a wrong day.
    Promise.all([recheckOlderEntriesOnce(services.store), recheckMovedDaysOnce(services.store)])
      .then(([older, moved]) => {
        if (older + moved > 0) void services.extraction.wake();
      })
      .catch(failed('could not look for older entries to organize again'));
    services.sync.start();
    // A PC that synced with its own hub before v0.6.0 pairs with it now (security spec §3).
    const { hub, secrets, fetch, nearby } = services.platform;
    pairOwnHubIfNeeded({ hub, secrets, fetch, store: services.store })
      .then((paired) => {
        if (paired) void services.sync.syncNow();
      })
      .catch(failed('could not pair with the hub on this PC'))
      // Then the recovery key (ADR-0036), again until the hub answers: a key made now is shown
      // once, in the main window.
      .finally(() => {
        let opened = false;
        startRecoveryKey(
          { hub, secrets, fetch, store: services.store },
          services.platform.scheduler,
          (recovery) => {
            // Keeps the database key's copy encrypted to the key this PC holds now (db_crypt/).
            services.platform.files
              .encryptionStatus()
              .catch(failed('could not check the database encryption'));
            if (recovery !== 'show_once' || opened) return;
            opened = true;
            services.platform.shell
              .openMain('timeline')
              .catch(failed('could not open the recovery key screen'));
          },
        );
      });
    // Shows this PC to phones over Bluetooth, if that is on (screen-time-goals.md §4).
    const showing = startNearby(
      { hub, secrets, fetch, nearby, store: services.store },
      services.platform.scheduler,
    );
    onAppEvent('network:changed', showing.networkChanged).catch(
      failed('could not subscribe to network changes'),
    );
    services.brief.start();
    // A brief the hub made arrives by sync; tell the person once.
    services.platform.scheduler.every(60_000, () => {
      services.brief.checkReceived().catch(failed('could not check for a new brief'));
    });
    onAppEvent('brief:make', ({ day }) => {
      // The failure is saved for Days to show.
      services.brief.makeNow(day).catch(failed('brief not made'));
    }).catch(failed('could not subscribe to brief requests'));
    startBackups(services);
    // Today's routine days (ADR-0031), and each new day's once the date changes.
    startRoutineDays({
      store: services.store,
      scheduler: services.platform.scheduler,
      today: () => localDate(services.store.clock.now(), services.timeZone.current()),
      onMade: () => void announce(services.store, services.platform),
    });
    // Hours older than 90 days become days (ADR-0043), with screen time off too.
    startScreenTimeFolding({
      store: services.store,
      scheduler: services.platform.scheduler,
      today: () => localDate(services.store.clock.now(), services.timeZone.current()),
      onFolded: () => void announce(services.store, services.platform),
    });
    // Task reminders and plan starts, when this PC is set to ring (product/tasks-routines-reminders.md §7).
    startReminders(
      createReminderChecker({
        store: services.store,
        timeZone: services.timeZone.current,
        notify: ({ title, planDate }) =>
          planDate
            ? services.platform.shell.notifyPlan(title, planDate)
            : services.platform.shell.notifyReminder(title),
      }),
      services.platform.scheduler,
    );
    // Screen time (screen-time.md): off until turned on; nothing is read or held before that.
    const screenTime = startScreenTime({
      store: services.store,
      scheduler: services.platform.scheduler,
      collector: services.platform.screenTime,
      timeZone: services.timeZone.current,
      announce: () => {
        emitAppEvent('logs:changed', { tables: ['screen_buckets', 'focus_blocks'] }).catch(
          failed('could not announce screen time'),
        );
      },
      notifyGoal: services.platform.shell.notifyGoal,
    });
    void screenTime.refresh();
    onAppEvent('screen:save', () => void screenTime.save()).catch(
      failed('could not subscribe to screen time saves'),
    );
    onAppEvent('screen:forget', () => void screenTime.forgetLastHour()).catch(
      failed('could not subscribe to Forget the last hour'),
    );
    // A changed model or key may clear whatever the queue is waiting for.
    onAppEvent('logs:changed', ({ tables }) => {
      if (!tables.includes('settings')) return;
      // The pause, the hours and the switch, for screen time too.
      void screenTime.refresh();
      services.extraction.resume();
      void services.sync.syncNow();
      void services.brief.wake();
      services.timeZone.refresh().catch(failed('could not refresh time zone'));
    }).catch(failed('could not subscribe to setting changes'));
    // This window does every write the main window asks for.
    serveActions(services.store, tauriActionBus, () => {
      void announce(services.store, services.platform);
      void services.extraction.wake();
      services.sync.schedule();
    }).catch(failed('could not serve actions'));
    if (import.meta.env.DEV) startTimerProbe();
  },
);
