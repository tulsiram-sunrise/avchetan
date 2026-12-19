import { createLogger } from '@avchetan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { type AppEventName, type AppEvents, onAppEvent } from './native/events';

const log = createLogger('events');

/** Subscribes for the component's lifetime; the latest `handler` is always used. */
export function useAppEvent<K extends AppEventName>(
  name: K,
  handler: (payload: AppEvents[K]) => void,
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const subscription = onAppEvent(name, (payload) => handlerRef.current(payload));
    subscription.catch(() => log.warn('could not subscribe', { event: name }));
    return () => {
      subscription.then((unsubscribe) => unsubscribe()).catch(() => undefined);
    };
  }, [name]);
}

/**
 * After any write, in this window or the other, every query on screen reads again (queries not
 * on screen are marked old). The phone does the same; a write's table list isn't needed, so a
 * missed table can't leave a stale screen (decided for v0.8.0 Day 1, 2026-12-18).
 */
export function useRefreshAfterWrites() {
  const queryClient = useQueryClient();
  useAppEvent('logs:changed', () => {
    void queryClient.invalidateQueries();
  });
}
