import { takeGoalNotices } from '@avchetan/core';
import type { ClientStore, ScreenTimeAdd } from '@avchetan/db/sqlite';
import { createLogger, localDate, toAppError } from '@avchetan/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { loadAppLock } from './app-lock';
import { appTimeZone } from './time-zone';

const log = createLogger('goal-notices');

/**
 * A notification when a screen time goal is passed or reached (docs/product/screen-time-goals.md
 * §1). Which goals and in what words is `takeGoalNotices`'; this only shows them. Tapping one
 * opens Screen time.
 */
const CHANNEL_ID = 'screen-goals';
const ID_PREFIX = 'screen-goal-';

let channelReady = false;

async function ensureChannel(): Promise<void> {
  if (channelReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Screen time goals',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  channelReady = true;
}

export const goalNoticesAllowed = async () => (await Notifications.getPermissionsAsync()).granted;

/** Asks Android for notifications unless it already allows them; true when it does. */
export async function askForGoalNotices(): Promise<boolean> {
  return (
    (await goalNoticesAllowed()) || (await Notifications.requestPermissionsAsync()).granted === true
  );
}

/**
 * After this phone recorded `added`. Without Android's permission nothing is marked as told, so
 * allowing it later the same day still brings the notification. It never throws.
 */
export async function showGoalNotices(
  store: ClientStore,
  added: readonly ScreenTimeAdd[],
): Promise<void> {
  try {
    if (added.length === 0 || !(await goalNoticesAllowed())) return;
    const today = localDate(store.clock.now(), appTimeZone());
    const { enabled } = await loadAppLock(store);
    const titles = await takeGoalNotices(store, { added, today, hideNames: enabled });
    if (titles.length === 0) return;
    await ensureChannel();
    for (const [index, title] of titles.entries()) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${ID_PREFIX}${Date.now()}-${index}`,
        content: { title, body: 'Tap to open Screen time' },
        // Now, on this channel.
        trigger: { channelId: CHANNEL_ID },
      });
    }
  } catch (error) {
    log.warn('could not notify about a goal', { code: toAppError(error).code });
  }
}

/** Whether a tapped notification is a goal's. */
export function isGoalNotice(response: Notifications.NotificationResponse | null): boolean {
  return response?.notification.request.identifier.startsWith(ID_PREFIX) ?? false;
}
