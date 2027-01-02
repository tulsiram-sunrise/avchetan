import type { UsagePage } from '@avchetan/core';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { countedPage } from '../navigation/counted-page';
import { useAppLock } from '../services/app-lock';
import { useServices } from '../services-context';

/** Counts a page for *What you use* when it comes on screen, and when the app comes back to it. */
export function usePageCount(page: UsagePage | null): void {
  const { uses } = useServices();
  const locked = useAppLock((state) => state.locked);
  useEffect(() => {
    if (!page || locked) return;
    uses.page(page);
    const returning = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !useAppLock.getState().locked) uses.page(page);
    });
    return () => returning.remove();
  }, [page, locked, uses]);
}

/** The screens that are one page; the Plan and Insights tabs count their own (segments.tsx). */
export function PageCounts() {
  usePageCount(countedPage(usePathname()));
  return null;
}
