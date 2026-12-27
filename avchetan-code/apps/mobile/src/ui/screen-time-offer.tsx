import { createLogger } from '@avchetan/shared';
import { router } from 'expo-router';
import { View } from 'react-native';
import { openUsageAccessSettings } from '../../modules/screen-usage';
import { openHelp } from '../help';
import {
  useDismissScreenTimeOffer,
  usePhoneScreenTime,
  useSetPhoneScreenTime,
} from '../queries/screen-time';
import { Button, Failure } from './parts';
import { Text } from './text';

const log = createLogger('screen-time');

/**
 * Once, on Today (docs/product/phone-screen-time.md §4), on a phone that has never turned its
 * screen time on. **Turn on** leads to the settings screen, where Android's page returns to, so
 * the person sees whether it worked. **Not now** hides the card for good.
 */
export function ScreenTimeOffer() {
  const phone = usePhoneScreenTime();
  const turnOn = useSetPhoneScreenTime();
  const dismiss = useDismissScreenTimeOffer();
  if (!phone.data || phone.data.enabled || phone.data.offered) return null;
  const { access } = phone.data;
  const busy = turnOn.isPending || dismiss.isPending;
  return (
    <View className="mx-4 mt-4 gap-2 rounded-lg border border-line bg-surfaceRaised p-4">
      <Text className="text-sm font-medium text-ink">See your phone’s screen time too?</Text>
      <Text className="text-sm text-inkMuted">
        It stays on your devices; Avchetan sees which app was open, never what was in it.
        {access ? '' : ' Android asks you to allow it: turn on Usage access for Avchetan there.'}
      </Text>
      <View className="flex-row gap-2">
        <Button
          primary
          label="Turn on"
          accessibilityLabel="Turn on this phone’s screen time"
          disabled={busy}
          onPress={() =>
            turnOn.mutate(true, {
              onSuccess: () => {
                router.push('/settings/screen-time');
                if (!access) openUsageAccessSettings();
              },
            })
          }
        />
        <Button
          label="Not now"
          accessibilityLabel="Not now, hide this for good"
          disabled={busy}
          onPress={() => dismiss.mutate()}
        />
      </View>
      <Failure error={turnOn.error ?? dismiss.error} />
    </View>
  );
}

/**
 * Screen time is on, but Android doesn't allow reading it. Android 15 and later may refuse the
 * switch itself for an app that isn't from Google Play, which only the guide can walk through.
 */
export function UsageAccessOff() {
  return (
    <View className="gap-2">
      <Text accessibilityRole="alert" className="text-sm text-danger">
        Usage access is off, so this phone’s screen time isn’t counted. Turn it on for Avchetan in
        Android’s settings.
      </Text>
      <View className="flex-row gap-2">
        <Button
          label="Open settings"
          accessibilityLabel="Open Android’s Usage access settings"
          onPress={openUsageAccessSettings}
        />
        <Button
          label="The switch is grey"
          accessibilityLabel="Help when the switch is grey or restricted"
          onPress={() =>
            void openHelp('usage-access-is-restricted').catch(() => log.warn('could not open help'))
          }
        />
      </View>
    </View>
  );
}
