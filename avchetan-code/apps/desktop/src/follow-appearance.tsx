import { loadAppearance, shownPalette, shownScheme, shownTheme } from '@avchetan/core';
import { useEffect } from 'react';
import type { AppServices } from './app-services';
import { useShownTheme } from './queries/appearance';
import { applyTheme } from './services/appearance';

/** Before the first render, so a window never flashes Classic before your theme. */
export async function applyStoredAppearance(services: AppServices): Promise<void> {
  const appearance = await loadAppearance(services.store);
  const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const theme = shownTheme(appearance);
  const scheme = shownScheme(appearance.mode, system);
  const accent = appearance.systemAccent
    ? await services.platform.shell.systemAccent().catch(() => null)
    : null;
  applyTheme(
    document.documentElement,
    theme,
    scheme,
    shownPalette(theme, scheme, appearance, accent?.[scheme]),
    appearance.density,
  );
}

/**
 * Keeps the window on the theme it should show: after a change in Settings → Appearance (in
 * either window), a theme or colours synced from another device, Windows switching light and
 * dark, or Windows' accent changing while this PC follows it.
 */
export function FollowAppearance() {
  const { theme, scheme, palette, density } = useShownTheme();
  useEffect(() => {
    if (theme) applyTheme(document.documentElement, theme, scheme, palette, density);
  }, [theme, scheme, palette, density]);
  return null;
}
