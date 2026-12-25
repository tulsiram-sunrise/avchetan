import type { ColorScheme } from '@avchetan/shared';
import { useEffect, useState } from 'react';

/** Whether a CSS media query matches now, following its changes. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    setMatches(media.matches);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/**
 * Windows' light or dark mode. What a window shows can differ (Appearance → Light or Dark):
 * use `useColorScheme` from queries/appearance for that.
 */
export function useSystemScheme(): ColorScheme {
  return useMediaQuery('(prefers-color-scheme: dark)') ? 'dark' : 'light';
}
