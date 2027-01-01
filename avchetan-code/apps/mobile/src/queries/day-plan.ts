import { PLAN_BREAK_PREFERENCE } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../services-context';

/** The break after an item of an hour or more, in minutes; 0 is off. Synced. */
export function usePlanBreak() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['settings', PLAN_BREAK_PREFERENCE.key],
    queryFn: () => PLAN_BREAK_PREFERENCE.load(store.db),
  });
}
