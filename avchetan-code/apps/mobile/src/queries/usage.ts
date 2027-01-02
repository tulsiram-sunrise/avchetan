import {
  clearUsageCounts,
  setUsageCounting,
  USAGE_COUNT_SETTING,
  whatYouUse,
} from '@avchetan/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PHONE_COMMANDS } from '../services/command-plan';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';
import { useToday } from './days';

const USAGE_KEY = ['usage'] as const;

/** *What you use* on this phone. */
export function useWhatYouUse() {
  const { store } = useServices();
  const today = useToday();
  return useQuery({
    queryKey: [...USAGE_KEY, 'shown', today],
    queryFn: () =>
      whatYouUse({
        store,
        today,
        timeZone: appTimeZone(),
        platform: 'phone',
        commands: PHONE_COMMANDS,
      }),
  });
}

export function useUsageCounting() {
  const { store } = useServices();
  return useQuery({
    queryKey: [...USAGE_KEY, 'counting'],
    queryFn: () => USAGE_COUNT_SETTING.load(store.db),
  });
}

export function useSetUsageCounting() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => setUsageCounting(store, on),
    onSuccess: () => client.invalidateQueries({ queryKey: USAGE_KEY }),
  });
}

export function useClearUsage() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => clearUsageCounts(store),
    onSuccess: () => client.invalidateQueries({ queryKey: USAGE_KEY }),
  });
}
