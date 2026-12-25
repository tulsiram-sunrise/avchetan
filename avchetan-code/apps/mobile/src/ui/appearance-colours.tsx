import { colourEditor, shownTheme } from '@avchetan/core';
import {
  type ColorScheme,
  flatten,
  OWN_COLOUR_ROLES,
  type OwnColourRole,
  type OwnColours,
  swatchesFor,
} from '@avchetan/shared';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useAppearance, useSaveDeviceColours, useWallpaperAccent } from '../queries/appearance';
import { useAction } from '../queries/entries';
import { usePalette, useScheme } from '../theme/theme';
import { ColourField } from './colour-field';
import { Button, Chip, Failure, SectionTitle } from './parts';
import { Text } from './text';

const LABELS: Record<OwnColourRole, string> = {
  accent: 'Accent',
  surface: 'Background',
  surfaceRaised: 'Panels',
  ink: 'Text',
  inkMuted: 'Muted text',
};

/** A colour as a `#rrggbb` swatch: Mica's see-through panels laid over its page. */
function opaque(color: string, page: string): string {
  const { r, g, b } = flatten(color, page);
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function DeviceSwitch(props: {
  label: string;
  value: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const palette = usePalette();
  return (
    <View className="flex-row items-center justify-between gap-3 px-4 py-3">
      <Text className="flex-1 text-base text-ink">{props.label}</Text>
      <Switch
        accessibilityLabel={props.label}
        value={props.value}
        disabled={props.disabled}
        trackColor={{ true: palette.accent, false: palette.line }}
        onValueChange={props.onChange}
      />
    </View>
  );
}

/**
 * More → Appearance → Colours (docs/product/new-look.md §6): the shown theme's colours, light
 * or dark, synced unless this phone keeps its own. What it shows and does is core's
 * `colourEditor`, shared with the PC; the phone has swatches and a hex box (no picker).
 */
export function ColoursSection() {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceColours();
  const setSynced = useAction('appearance.setColours');
  const [editing, setEditing] = useState<ColorScheme>(useScheme());
  const data = appearance.data;
  const wallpaper = useWallpaperAccent(true);
  if (!data) return null;

  const theme = shownTheme(data);
  const editor = colourEditor({
    theme,
    scheme: editing,
    colours: data,
    systemAccent: wallpaper.data?.[editing],
  });
  const { base, yours, ownHere } = editor;
  const busy = saveDevice.isPending || setSynced.isPending;
  const following = data.systemAccent;
  // Android 11 and older have no wallpaper colours: the switch isn't shown.
  const wallpaperKnown = wallpaper.data != null;
  const save = (colours: OwnColours | undefined) => {
    if (!colours) return;
    if (ownHere) saveDevice.mutate({ ownColours: colours });
    else setSynced.mutate({ colours });
  };

  return (
    <View>
      <SectionTitle title="Colours" />
      <Text className="px-4 pb-2 text-sm text-inkMuted">
        {theme.name}'s colours, for{' '}
        {ownHere ? 'this phone only.' : 'every device that shows it, unless one keeps its own.'}
      </Text>
      <View className="flex-row gap-2 px-4 pb-3">
        {(['light', 'dark'] as const).map((scheme) => (
          <Chip
            key={scheme}
            tab
            menu={false}
            label={scheme === 'light' ? 'Light' : 'Dark'}
            active={editing === scheme}
            onPress={() => setEditing(scheme)}
          />
        ))}
      </View>
      {OWN_COLOUR_ROLES.map((role) => (
        <ColourField
          key={role}
          label={LABELS[role]}
          defaultColour={opaque(base[role], base.surface)}
          chosen={yours?.[role]}
          swatches={swatchesFor(base, role)}
          problems={editor.problemsFor(role)}
          disabled={busy || (role === 'accent' && following)}
          onChange={(colour) => save(editor.setColour(role, colour))}
        />
      ))}
      {following ? (
        <Text className="px-4 py-2 text-sm text-inkMuted">
          The accent follows Android's wallpaper colour.
        </Text>
      ) : null}
      {[0, 1, 2].map((index) => (
        <ColourField
          key={`chart-${index}`}
          label={`Chart ${index + 1}`}
          defaultColour={base.chart[index] as string}
          chosen={editor.chartColour(index)}
          swatches={swatchesFor(base, 'chart', index)}
          problems={[]}
          disabled={busy}
          onChange={(colour) => save(editor.setChartColour(index, colour))}
        />
      ))}
      <View className="flex-row flex-wrap gap-2 px-4 py-3">
        {editing === 'dark' ? (
          <Button
            label="Make dark from light"
            disabled={busy || editor.makeDarkFromLight() === undefined}
            onPress={() => save(editor.makeDarkFromLight())}
          />
        ) : null}
        <Button
          label="Reset to default"
          accessibilityLabel={`Reset ${theme.name}'s colours to default, light and dark`}
          disabled={busy || !editor.changed}
          onPress={() => save(editor.reset())}
        />
      </View>
      <DeviceSwitch
        label="Use different colours on this phone"
        value={ownHere}
        disabled={busy}
        onChange={(on) => saveDevice.mutate({ ownColours: on ? data.syncedColours : null })}
      />
      {wallpaperKnown || following ? (
        <DeviceSwitch
          label="Follow Android's wallpaper colour"
          value={following}
          disabled={busy}
          onChange={(on) => saveDevice.mutate({ systemAccent: on })}
        />
      ) : null}
      <View className="px-4">
        <Failure error={saveDevice.error ?? setSynced.error} />
      </View>
    </View>
  );
}
