import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { useAppEvent } from '../use-app-event';

type TeachRequests = {
  /** What `/teach` in the capture box asked for, until it is taken; empty for nothing typed. */
  wish: string | null;
  taken: () => void;
};

const TeachRequestContext = createContext<TeachRequests>({ wish: null, taken: () => {} });

/** Keeps `/teach`'s wish until Settings shows it: the page may not be open, or be locked. */
export function TeachRequestProvider(props: { initial: string | null; children: ReactNode }) {
  const [wish, setWish] = useState(props.initial);
  useAppEvent('main:navigate', ({ view, text }) => {
    if (view === 'settings' && typeof text === 'string') setWish(text);
  });
  const taken = useCallback(() => setWish(null), []);
  const value = useMemo(() => ({ wish, taken }), [wish, taken]);
  return (
    <TeachRequestContext.Provider value={value}>{props.children}</TeachRequestContext.Provider>
  );
}

export const useTeachRequest = () => useContext(TeachRequestContext);
