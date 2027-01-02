import type { UsagePage } from '@avchetan/core';
import { useCallback, useEffect } from 'react';
import type { MainView } from '../native/events';
import { useServices } from '../services-context';
import { useAppEvent } from '../use-app-event';

/** What a page counts as in *What you use*; setup and its check aren't counted. */
function countedAs(view: MainView): UsagePage | null {
  if (view === 'setup' || view === 'check') return null;
  return view === 'timeline' ? 'today' : view;
}

/** Counts each page shown, also when this window is opened again on the one it was left on. */
export function usePageCounts(view: MainView, hidden: boolean): void {
  const { usage } = useServices();
  const count = useCallback(
    (shown: MainView) => {
      const page = countedAs(shown);
      if (page) usage.page(page);
    },
    [usage],
  );
  useEffect(() => {
    if (!hidden) count(view);
  }, [view, hidden, count]);
  useAppEvent('main:navigate', (payload) => {
    if (!hidden && payload.view === view) count(view);
  });
}
