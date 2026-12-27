import { APP_LETTER_INK, appIconOf, appIconsQuery, appLetter } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { Image, View } from 'react-native';
import { useServices } from '../services-context';
import { Text } from './text';

const SIZE = 24;

/**
 * An app's icon beside its name (docs/product/phone-screen-time.md §5), or a coloured circle with
 * its first letter. Only a picture of the name next to it, so TalkBack skips it. `png` is one read
 * from Android just now, for an app that isn't recorded yet.
 */
export function AppIcon(props: { app: string; name: string; png?: string | undefined }) {
  const { app, name, png } = props;
  const { store } = useServices();
  const icons = useQuery(appIconsQuery(store));
  const saved = icons.data ? appIconOf(icons.data, app) : undefined;
  const icon = png ? `data:image/png;base64,${png}` : saved;
  if (icon) {
    return (
      <Image
        source={{ uri: icon }}
        style={{ width: SIZE, height: SIZE }}
        // Android fades pictures in, which flickers down a list.
        fadeDuration={0}
        importantForAccessibility="no"
      />
    );
  }
  // The empty space first, so no letter flashes before the icon.
  if (icons.isPending) return <View style={{ width: SIZE, height: SIZE }} />;
  const { letter, colour } = appLetter(app, name);
  return (
    <View
      className="items-center justify-center rounded-full"
      style={{ width: SIZE, height: SIZE, backgroundColor: colour }}
      importantForAccessibility="no-hide-descendants"
    >
      <Text className="text-xs font-semibold" style={{ color: APP_LETTER_INK }}>
        {letter}
      </Text>
    </View>
  );
}
