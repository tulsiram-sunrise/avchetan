import {
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import type { FontRole } from '../theme/fonts';
import { useFontFamily } from '../theme/theme';

/**
 * React Native's Text and TextInput in the theme's fonts (docs/product/new-look.md §1). Every
 * screen imports these, never the ones from react-native. `font` picks the heading or numbers
 * font; the weight classes (`font-semibold`) still work, as each font is bundled in two weights.
 */

export function Text({ font = 'text', style, ...props }: TextProps & { font?: FontRole }) {
  const family = useFontFamily(font);
  return <NativeText {...props} style={family ? [{ fontFamily: family }, style] : style} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  const family = useFontFamily('text');
  return <NativeTextInput {...props} style={family ? [{ fontFamily: family }, style] : style} />;
}
