import type { ColorMode, ColorScheme, Palette } from '@avchetan/shared';
import { useEffect } from 'react';
import { setWidgetLook } from '../../modules/widget-look';
import { widgetLook } from './widget-look';

/** Gives the home-screen widget the shown colours whenever they, or light or dark, change. */
export function useWidgetFollowsTheme(
  palettes: Record<ColorScheme, Palette> | undefined,
  mode: ColorMode | undefined,
) {
  useEffect(() => {
    if (palettes && mode) setWidgetLook(widgetLook(palettes, mode));
  }, [palettes, mode]);
}
