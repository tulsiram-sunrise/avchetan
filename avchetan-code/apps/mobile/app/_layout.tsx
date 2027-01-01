// First: every module's logger writes to the phone's log (More → Log) from the start.
import '../src/platform/app-log';
import '../global.css';
import { loadDetailedLogUntil } from '@avchetan/core';
import { createLogger, toAppError } from '@avchetan/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { onShare, takeShared } from '../modules/share-intent';
import { type AppServices, getAppServices } from '../src/app-services';
import { detailedLog } from '../src/platform/app-log';
import { expoDeviceLock } from '../src/platform/device-lock';
import { prefetchAppearance, useShownAppearance } from '../src/queries/appearance';
import { useScreenWidget } from '../src/queries/screen-widget';
import { useWidgetToday } from '../src/queries/widget-today';
import { queryClient, refreshAll } from '../src/query-client';
import { appLeft, appReturned, startAppLock } from '../src/services/app-lock';
import { registerBackgroundWork } from '../src/services/background';
import { reminderDay, scheduleBriefReminder } from '../src/services/brief-reminder';
import { choreEveningDay } from '../src/services/chore-evening';
import { watchAppState } from '../src/services/foreground';
import { isGoalNotice } from '../src/services/goal-notices';
import { scheduleNotifications } from '../src/services/notifications';
import { readScreenUsage } from '../src/services/screen-usage';
import { draftWithShared } from '../src/services/share';
import { isTaskReminder } from '../src/services/task-reminders';
import { ServicesProvider } from '../src/services-context';
import { useDraft } from '../src/stores/draft';
import { useReduceMotion } from '../src/theme/motion';
import { AppTheme, DefaultAppTheme } from '../src/theme/theme';
import { useWidgetFollowsTheme } from '../src/theme/widget-follows-theme';
import { lockedScreenLayout } from '../src/ui/lock-screen';
import { HelpLink } from '../src/ui/parts';
import { Text } from '../src/ui/text';
import { UndoProvider } from '../src/ui/undo-bar';

/** The saved *Detailed log for 1 hour* (More → Log), at startup and when the app comes back. */
function applyDetailedLog(services: AppServices): void {
  loadDetailedLogUntil(services.store)
    .then((until) => detailedLog.apply(until))
    .catch(() => log.warn('could not read the detailed log setting'));
}

const log = createLogger('app');

// The splash (the icon on the app's background) stays until the database is open, so there is no
// blank frame or spinner between it and the first screen.
SplashScreen.preventAutoHideAsync().catch(() => log.warn('could not keep the splash screen'));

/** A link straight to a screen (the widget opens `/capture`) still has the tabs beneath it. */
export const unstable_settings = { initialRouteName: '(tabs)' };

// A reminder that arrives while the app is open still shows.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * A tapped brief reminder opens Days on its day, which makes or fetches the brief; the chore
 * notification opens the day its checklist is on; a task reminder opens Tasks, a goal
 * Screen time.
 */
function OpenTappedReminder() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const page = isTaskReminder(response ?? null)
      ? '/tasks'
      : isGoalNotice(response ?? null)
        ? '/screen-time'
        : null;
    if (page) {
      router.navigate(page);
      void Notifications.clearLastNotificationResponseAsync();
      return;
    }
    const day = reminderDay(response ?? null) ?? choreEveningDay(response ?? null);
    if (!day) return;
    router.navigate({ pathname: '/', params: { day } });
    void Notifications.clearLastNotificationResponseAsync();
  }, [response]);
  return null;
}

/**
 * Text or a link shared from another app opens the capture screen with it
 * (docs/product/tasks-routines-reminders.md §12), whether the share started the app or reached
 * it while open. Nothing is saved until you tap Save.
 */
function OpenShared() {
  useEffect(() => {
    const open = () => {
      const shared = takeShared();
      if (!shared) return;
      const { text, setText } = useDraft.getState();
      setText(draftWithShared(text, shared));
      log.info('share received', { chars: shared.text.length });
      router.navigate({ pathname: '/capture', params: { from: 'share' } });
    };
    open();
    return onShare(open);
  }, []);
  return null;
}

/** Your theme and light or dark (Settings → Appearance), once read; Classic until then. */
function ThemeFromAppearance({ children }: { children: ReactNode }) {
  const shown = useShownAppearance();
  useWidgetFollowsTheme(shown?.palettes, shown?.mode);
  // What the widgets show comes along with their colours.
  useWidgetToday();
  useScreenWidget();
  if (!shown) return children;
  return (
    <AppTheme
      theme={shown.theme}
      scheme={shown.scheme}
      palette={shown.palette}
      density={shown.density}
    >
      {children}
    </AppTheme>
  );
}

type Startup =
  | { status: 'opening' }
  | { status: 'failed' }
  | { status: 'ready'; services: AppServices };

function AppRoutes({ startup }: { startup: Startup }) {
  // Screens and the capture sheet appear without sliding while Android's animations are off.
  const still = useReduceMotion();
  if (startup.status === 'failed') {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-surface p-6">
        <Text className="text-center text-base text-ink">
          Avchetan couldn't open its database. Close the app and open it again.{' '}
          <HelpLink code="database_unavailable" />
        </Text>
      </View>
    );
  }
  if (startup.status === 'opening') {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator />
      </View>
    );
  }
  return (
    <ServicesProvider services={startup.services}>
      <QueryClientProvider client={queryClient}>
        <ThemeFromAppearance>
          <UndoProvider>
            <Stack
              screenLayout={lockedScreenLayout}
              screenOptions={still ? { animation: 'none' } : {}}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="capture"
                options={{
                  presentation: 'formSheet',
                  headerShown: false,
                  sheetAllowedDetents: [0.6],
                  sheetGrabberVisible: true,
                }}
              />
              <Stack.Screen name="log/[id]" options={{ title: 'Entry' }} />
              <Stack.Screen name="search" options={{ title: 'Search' }} />
              <Stack.Screen name="people/index" options={{ title: 'People' }} />
              <Stack.Screen name="people/[id]" options={{ title: 'Person' }} />
              <Stack.Screen name="tags" options={{ title: 'Tags' }} />
              <Stack.Screen name="tag" options={{ title: 'Tag' }} />
              <Stack.Screen name="projects" options={{ title: 'Projects' }} />
              <Stack.Screen name="project/[id]" options={{ title: 'Project' }} />
              <Stack.Screen name="trends" options={{ title: 'Trends' }} />
              <Stack.Screen name="screen-time" options={{ title: 'Screen time' }} />
              <Stack.Screen name="settings/appearance" options={{ title: 'Appearance' }} />
              <Stack.Screen name="plan-day" options={{ title: 'Plan my day' }} />
              <Stack.Screen name="routines" options={{ title: 'Routines' }} />
              <Stack.Screen name="routine/[id]" options={{ title: 'Routine' }} />
              <Stack.Screen name="settings/ai-models" options={{ title: 'AI models' }} />
              <Stack.Screen name="settings/sync" options={{ title: 'Sync' }} />
              <Stack.Screen name="settings/data" options={{ title: 'Your data' }} />
              <Stack.Screen name="settings/brief" options={{ title: 'Daily brief' }} />
              <Stack.Screen name="settings/reminders" options={{ title: 'Reminders' }} />
              <Stack.Screen name="settings/private-tags" options={{ title: 'Private tags' }} />
              <Stack.Screen
                name="settings/screen-time"
                options={{ title: 'Screen time settings' }}
              />
              <Stack.Screen name="settings/voice" options={{ title: 'Voice' }} />
              <Stack.Screen name="settings/app-lock" options={{ title: 'App lock' }} />
              <Stack.Screen name="settings/learned" options={{ title: 'What Avchetan learned' }} />
              <Stack.Screen name="settings/taught" options={{ title: 'Taught' }} />
              <Stack.Screen name="settings/pair" options={{ title: 'Scan pairing code' }} />
              <Stack.Screen name="settings/check" options={{ title: 'Setup check' }} />
              <Stack.Screen name="settings/log" options={{ title: 'Log' }} />
              <Stack.Screen name="settings/about" options={{ title: 'About' }} />
              <Stack.Screen name="settings/time-zone" options={{ title: 'Time zone' }} />
              <Stack.Screen name="setup" options={{ title: 'Welcome', headerBackVisible: false }} />
              <Stack.Screen
                name="recovery-key"
                options={{ title: 'Recovery key', headerBackVisible: false, gestureEnabled: false }}
              />
            </Stack>
          </UndoProvider>
        </ThemeFromAppearance>
        <OpenTappedReminder />
        <OpenShared />
      </QueryClientProvider>
    </ServicesProvider>
  );
}

export default function RootLayout() {
  const [startup, setStartup] = useState<Startup>({ status: 'opening' });

  useEffect(() => {
    let stopWatching = () => {};
    getAppServices()
      .then(async (services) => {
        // Before any screen shows: locked when the lock is on (docs/product/app-lock.md). If the
        // setting can't be read, the app stays locked; unlocking still works.
        await startAppLock(services.store, expoDeviceLock).catch(() =>
          log.error('could not read the app lock setting'),
        );
        await prefetchAppearance(services.store).catch(() =>
          log.warn('could not read the appearance settings'),
        );
        return services;
      })
      .then(
        (services) => {
          applyDetailedLog(services);
          services.extraction.start();
          services.sync.start();
          services.brief.start();
          void scheduleBriefReminder(services.store);
          void scheduleNotifications(services.store);
          void registerBackgroundWork();
          void readScreenUsage(services);
          stopWatching = watchAppState(AppState, {
            onActive: () => {
              appReturned(Date.now());
              applyDetailedLog(services);
              // Android may have stopped timers, and the background task may have changed rows.
              refreshAll();
              void services.extraction.wake();
              // The new screen time goes with this sync.
              void readScreenUsage(services).then(() => services.sync.syncNow());
              void services.brief.wake();
              void scheduleBriefReminder(services.store);
              void scheduleNotifications(services.store);
            },
            // Timers stop now, so a change waiting out the sync debounce would wait until the app
            // came back. Requests still run, so send it before leaving.
            onLeave: () => {
              // Memory only, never saved, so the wall clock is fine here (CLAUDE.md rule 5).
              appLeft(Date.now());
              void services.sync.syncNow();
            },
          });
          setStartup({ status: 'ready', services });
        },
        (error) => {
          log.error('startup failed', { code: toAppError(error).code });
          setStartup({ status: 'failed' });
        },
      );
    return () => stopWatching();
  }, []);

  useEffect(() => {
    if (startup.status === 'opening') return;
    SplashScreen.hideAsync().catch(() => log.warn('could not hide the splash screen'));
  }, [startup.status]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DefaultAppTheme>
        <AppRoutes startup={startup} />
      </DefaultAppTheme>
    </GestureHandlerRootView>
  );
}
