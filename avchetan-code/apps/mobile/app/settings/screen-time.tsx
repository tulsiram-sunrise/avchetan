import { displayAppName } from '@avchetan/core';
import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useAction } from '../../src/queries/entries';
import {
  type PhoneApp,
  useIgnoredApps,
  usePhoneApps,
  usePhoneScreenTime,
  useSetPhoneScreenTime,
} from '../../src/queries/screen-time';
import { AppIcon } from '../../src/ui/app-icon';
import { Button, Failure } from '../../src/ui/parts';
import { PickSheet } from '../../src/ui/pick-sheet';
import { GoalsSetting } from '../../src/ui/screen-goals';
import { UsageAccessOff } from '../../src/ui/screen-time-offer';
import { ScreenWidgetSetting } from '../../src/ui/screen-widget-setting';
import { Text } from '../../src/ui/text';

/** More → Screen time settings (docs/product/phone-screen-time.md §4). */
export default function ScreenTimeSettingsScreen() {
  const phone = usePhoneScreenTime();
  const change = useSetPhoneScreenTime();
  const enabled = phone.data?.enabled ?? false;
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-base text-ink">Count this phone’s screen time</Text>
          <Text className="text-sm text-inkMuted">
            How long each app is open, hour by hour, from when you turn this on. Never what is in
            it. It stays on your devices.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Count this phone’s screen time"
          value={enabled}
          disabled={!phone.isSuccess || change.isPending}
          onValueChange={(on) => change.mutate(on)}
        />
      </View>
      {phone.data && enabled && !phone.data.access ? <UsageAccessOff /> : null}
      {phone.data && enabled && phone.data.access ? (
        <Text className="text-sm text-inkMuted">
          Usage access is on. New time shows each time you open Avchetan. The home screen, Avchetan
          itself and password managers are never counted.
        </Text>
      ) : null}
      <GoalsSetting />
      <IgnoredApps />
      <ScreenWidgetSetting />
      <Failure error={phone.error ?? change.error} />
    </ScrollView>
  );
}

/** The synced list **Ignore app** on the card adds to; here an app can go on it before it is used. */
function IgnoredApps() {
  const ignored = useIgnoredApps();
  const takeOff = useAction('screen.unignoreApp');
  const ignore = useAction('screen.ignoreApp');
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<PhoneApp | null>(null);
  const apps = usePhoneApps(choosing);
  const rows = ignored.data ?? [];
  const listed = new Set(rows.map((row) => row.app.toLowerCase()));
  const options = (apps.data ?? [])
    .filter(({ app }) => !listed.has(app.toLowerCase()))
    .map(({ app, appName, png }) => ({
      value: app,
      label: appName,
      icon: <AppIcon app={app} name={appName} png={png} />,
    }));
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-base text-ink">
        Ignored apps
      </Text>
      <Text className="text-sm text-inkMuted">
        Never counted, on any of your devices. Taking one off counts it again from then on.
      </Text>
      {rows.map((row) => {
        const name = displayAppName(row.app, row.appName);
        return (
          <View key={row.id} className="flex-row items-center gap-2">
            <AppIcon app={row.app} name={name} png={row.png} />
            <Text className="flex-1 text-sm text-ink">{name}</Text>
            <Button
              label="Take off"
              accessibilityLabel={`Take ${name} off the ignored apps`}
              disabled={takeOff.isPending}
              onPress={() => takeOff.mutate({ app: row.app })}
            />
          </View>
        );
      })}
      {chosen ? (
        <View className="gap-2">
          <Text className="text-sm text-ink">
            Ignore {chosen.appName}? Avchetan stops counting it, and its past screen time and goals
            are deleted on all your devices.
          </Text>
          <View className="flex-row gap-2">
            <Button
              primary
              label={ignore.isPending ? 'Ignoring…' : 'Ignore and delete'}
              disabled={ignore.isPending}
              onPress={() =>
                ignore.mutate(
                  { app: chosen.app, appName: chosen.appName },
                  { onSuccess: () => setChosen(null) },
                )
              }
            />
            <Button label="Cancel" onPress={() => setChosen(null)} />
          </View>
        </View>
      ) : (
        <View className="flex-row">
          <Button label="Ignore an app…" onPress={() => setChoosing(true)} />
        </View>
      )}
      <PickSheet
        open={
          choosing && apps.isSuccess
            ? { title: 'Which app should Avchetan ignore?', options, selected: '' }
            : undefined
        }
        onPick={(app) => {
          setChosen(apps.data?.find((row) => row.app === app) ?? null);
          setChoosing(false);
        }}
        onClose={() => setChoosing(false)}
      />
      <Failure error={ignored.error ?? takeOff.error ?? ignore.error ?? apps.error} />
    </View>
  );
}
