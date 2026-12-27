import { Pressable, View } from 'react-native';
import { useSetWidgetWhileLocked, useWidgetWhileLocked } from '../queries/screen-widget';
import { useAppLock } from '../services/app-lock';
import { WIDGET_WHILE_LOCKED, type WidgetWhileLocked } from '../services/screen-widget';
import { Failure } from './parts';
import { Text } from './text';

const LABELS: Record<WidgetWhileLocked, string> = {
  hide: 'Hide it',
  total: 'Total only',
  apps: 'Top 5 apps',
};

/** What the home-screen widget shows with the app lock on (docs/product/phone-screen-time.md §6). */
export function ScreenWidgetSetting() {
  const lockOn = useAppLock((state) => state.settings.enabled);
  const chosen = useWidgetWhileLocked();
  const choose = useSetWidgetWhileLocked();
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-base text-ink">
        Screen time widget
      </Text>
      <Text className="text-sm text-inkMuted">
        {lockOn
          ? 'Your app lock is on, and anyone can see your home screen. Choose what the widget shows there.'
          : 'Add it from your home screen’s widgets. It shows today’s total, top apps and goals. With the app lock on, you can choose here what it shows.'}
      </Text>
      {lockOn
        ? WIDGET_WHILE_LOCKED.map((show) => (
            <Pressable
              key={show}
              accessibilityRole="radio"
              accessibilityLabel={LABELS[show]}
              accessibilityState={{ checked: chosen.data === show, disabled: choose.isPending }}
              disabled={choose.isPending}
              onPress={() => choose.mutate(show)}
              className="flex-row items-center gap-3 py-1"
            >
              <Text className="text-base text-ink">{chosen.data === show ? '◉' : '○'}</Text>
              <Text className="text-base text-ink">{LABELS[show]}</Text>
            </Pressable>
          ))
        : null}
      <Failure error={chosen.error ?? choose.error} />
    </View>
  );
}
