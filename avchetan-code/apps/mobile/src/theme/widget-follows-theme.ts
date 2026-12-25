import type { ColorMode, Theme } from '@avchetan/shared';
import { useEffect } from 'react';
import { setWidgetLook } from '../../modules/widget-look';
import { widgetLook } from './widget-look';

/** Gives the home-screen widget the theme's colours whenever the theme or light or dark changes. */
export function useWidgetFollowsTheme(theme: Theme | undefined, mode: ColorMode | undefined) {
  useEffect(() => {
    if (theme && mode) setWidgetLook(widgetLook(theme, mode));
  }, [theme, mode]);
}
