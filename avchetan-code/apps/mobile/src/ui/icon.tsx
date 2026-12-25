import { ICON_PATHS, type IconName } from '@avchetan/shared';
import { SvgXml } from 'react-native-svg';
import { useTheme } from '../theme/theme';

/** One of the menus' icons, the same drawings as the PC's, with the theme's stroke. */
export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  const stroke = useTheme().shape.iconStroke;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
  return (
    <SvgXml
      xml={xml}
      width={size}
      height={size}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
