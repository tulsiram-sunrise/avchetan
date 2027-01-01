import {
  loadRingSetting,
  loadRings,
  PLAN_RING_PREFIX,
  REMINDERS_AHEAD,
  type Ring,
  TASK_RING_PREFIX,
} from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger, isValidLocalDate, type LocalDate, toAppError } from '@avchetan/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { loadAppLock } from './app-lock';
import { appTimeZone } from './time-zone';

const log = createLogger('task-reminders');

/**
 * Task reminders on the phone (docs/product/tasks-routines-reminders.md §7) and the starts of day
 * plans that notify (docs/product/day-planner.md#2-during-the-day): handed to Android's alarms as
 * local notifications, so nothing waits in the background. Without the *Alarms &
 * reminders* permission Android may deliver them a few minutes late; with it, at the minute.
 */
const REMINDERS_CHANNEL = 'reminders';
const PLAN_CHANNEL = 'day-plan';
/** The phone rings unless the person turns it off (R25). */
export const PHONE_RINGS_BY_DEFAULT = true;

let channelReady = false;

async function ensureChannel(): Promise<void> {
  if (channelReady || Platform.OS !== 'android') return;
  const importance = Notifications.AndroidImportance.HIGH;
  await Notifications.setNotificationChannelAsync(REMINDERS_CHANNEL, {
    name: 'Task reminders',
    importance,
  });
  await Notifications.setNotificationChannelAsync(PLAN_CHANNEL, { name: 'Day plan', importance });
  channelReady = true;
}

export const loadPhoneRing = (store: ClientStore) => loadRingSetting(store, PHONE_RINGS_BY_DEFAULT);

/** Whether Android lets reminders come at the exact minute (always on Android 11 and older). */
export async function exactAlarmsAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch (error) {
    log.warn('could not read the exact alarm permission', { code: toAppError(error).code });
    return false;
  }
}

/**
 * Opens Android's *Alarms & reminders* page for Avchetan and resolves with the answer once the
 * person comes back. Reminders already scheduled are set again so they use it.
 */
export async function askForExactAlarms(store: ClientStore): Promise<boolean> {
  let granted = false;
  try {
    granted = (await Notifications.requestExactAlarmPermissionsAsync()).granted;
  } catch (error) {
    log.warn('could not ask for exact alarms', { code: toAppError(error).code });
  }
  if (granted) await scheduleTaskReminders(store, { force: true });
  return granted;
}

const same = ({ content }: Notifications.NotificationRequest, ring: Ring) =>
  content.title === ring.title &&
  content.body === ring.body &&
  (content.data as { at?: unknown } | null)?.at === ring.at;

const isOurs = (id: string) => id.startsWith(TASK_RING_PREFIX) || id.startsWith(PLAN_RING_PREFIX);

/**
 * Makes Android's scheduled reminders match the tasks and plans: the next ones ahead (up to 50 in
 * all), for what is still open, and none when this phone doesn't ring. Safe after every write and sync; only what
 * changed is touched. `force` sets them all again (after the exact-alarm permission changes).
 */
export async function scheduleTaskReminders(
  store: ClientStore,
  options: { force?: boolean } = {},
): Promise<void> {
  try {
    const [ring, lock, permission, scheduled] = await Promise.all([
      loadPhoneRing(store),
      loadAppLock(store),
      Notifications.getPermissionsAsync(),
      Notifications.getAllScheduledNotificationsAsync(),
    ]);
    const wanted =
      ring && permission.granted
        ? await loadRings(store, {
            after: store.clock.now(),
            timeZone: appTimeZone(),
            hideNames: lock.enabled,
            limit: REMINDERS_AHEAD,
          })
        : [];
    const byId = new Map(wanted.map((ring) => [ring.key, ring]));
    const kept = new Set<string>();
    for (const request of scheduled) {
      if (!isOurs(request.identifier)) continue;
      const ring = byId.get(request.identifier);
      if (ring && !options.force && same(request, ring)) {
        kept.add(request.identifier);
        continue;
      }
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
    }
    if (byId.size > kept.size) await ensureChannel();
    for (const [identifier, ring] of byId) {
      if (kept.has(identifier)) continue;
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: ring.title,
          body: ring.body,
          data: { at: ring.at, planDate: ring.planDate },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: Date.parse(ring.at),
          channelId: ring.planDate ? PLAN_CHANNEL : REMINDERS_CHANNEL,
        },
      });
    }
  } catch (error) {
    log.warn('could not schedule task reminders', { code: toAppError(error).code });
  }
}

/** Whether a tapped notification is a task reminder (it opens Tasks). */
export function isTaskReminder(response: Notifications.NotificationResponse | null): boolean {
  return response?.notification.request.identifier.startsWith(TASK_RING_PREFIX) ?? false;
}

/** The day whose plan a tapped notification is about, if it is one. */
export function planNoticeDay(
  response: Notifications.NotificationResponse | null,
): LocalDate | null {
  const request = response?.notification.request;
  if (!request?.identifier.startsWith(PLAN_RING_PREFIX)) return null;
  const day = (request.content.data as { planDate?: unknown } | null)?.planDate;
  return typeof day === 'string' && isValidLocalDate(day) ? day : null;
}
