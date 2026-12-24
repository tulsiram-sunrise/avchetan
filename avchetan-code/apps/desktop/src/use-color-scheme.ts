import type { ColorScheme } from '@avchetan/shared';
import { useEffect, useState } from 'react';

const query = '(prefers-color-scheme: dark)';

/**
 * Windows' light or dark mode. What a window shows can differ (Appearance → Light or Dark):
 * use `useColorScheme` from queries/appearance for that.
 */
export function useSystemScheme(): ColorScheme {
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return dark ? 'dark' : 'light';
}
