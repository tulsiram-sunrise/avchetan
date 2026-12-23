import { loadTimeZone, saveTimeZone } from '@avchetan/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { refreshAll } from '../query-client';
import { scheduleNotifications } from '../services/notifications';
import { refreshTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';

/** More → Time zone: the zone chosen on this phone, or null for Android's. */
export function useTimeZoneChoice() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['settings', 'general.timezone'],
    queryFn: () => loadTimeZone(store),
  });
}

export function useSetTimeZone() {
  const { store, sync } = useServices();
  return useMutation({
    mutationKey: ['settings.timezone'],
    mutationFn: async (zone: string | null) => {
      await saveTimeZone(store, zone);
      await refreshTimeZone(store);
    },
    onSuccess: () => {
      // Days, today and every reminder's time move to the new zone.
      refreshAll();
      void scheduleNotifications(store);
      // The hub makes the brief by this phone's zone too.
      void sync.syncNow();
    },
  });
}
