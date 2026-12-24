import { loadAppearance, shownScheme, shownTheme } from '@avchetan/core';
import { useEffect } from 'react';
import type { AppServices } from './app-services';
import { useShownTheme } from './queries/appearance';
import { applyTheme } from './services/appearance';

/** Before the first render, so a window never flashes Classic before your theme. */
export async function applyStoredAppearance(services: AppServices): Promise<void> {
  const appearance = await loadAppearance(services.store);
  const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  applyTheme(
    document.documentElement,
    shownTheme(appearance),
    shownScheme(appearance.mode, system),
  );
}

/**
 * Keeps the window on the theme it should show: after a change in Settings → Appearance (in
 * either window), a theme synced from another device, or Windows switching light and dark.
 */
export function FollowAppearance() {
  const { theme, scheme } = useShownTheme();
  useEffect(() => {
    if (theme) applyTheme(document.documentElement, theme, scheme);
  }, [theme, scheme]);
  return null;
}
