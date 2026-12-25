import { View, type ViewProps, type ViewStyle } from 'react-native';
import { panelStyle } from '../theme/shape';
import { usePalette, useTheme } from '../theme/theme';

/** The theme's panel style; `background` replaces the raised panel colour (a tile's, say). */
export function usePanelStyle(background?: string): ViewStyle {
  return panelStyle(useTheme(), usePalette(), background);
}

/** A card drawn in the theme's shape (its corner, padding, line and shadow). */
export function Panel({ style, ...props }: ViewProps) {
  return <View {...props} style={[usePanelStyle(), style]} />;
}
