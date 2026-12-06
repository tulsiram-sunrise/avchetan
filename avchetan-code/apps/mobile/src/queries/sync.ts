import {
  isPaired,
  loadServerUrls,
  loadSyncStatus,
  loadSyncWarning,
  pairWithLink,
  removeConnection,
  saveServerUrls,
} from '@avchetan/sync';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { thisPhone } from '../services/sync';
import { useServices } from '../services-context';
import { recoveryStateQuery } from './recovery-key';

const connectionQuery = ['settings', 'sync.connection'] as const;
/** A cycle runs in the background, so the screen checks how it went. */
const STATUS_REFRESH_MS = 3_000;

export function useConnection() {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: connectionQuery,
    queryFn: async () => ({
      urls: await loadServerUrls(store),
      paired: await isPaired(store, platform.secrets),
    }),
  });
}

export function useSyncStatus() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['sync', 'status'],
    queryFn: () => loadSyncStatus(store),
    refetchInterval: STATUS_REFRESH_MS,
  });
}

/** How often Days checks whether entries have waited too long for a sync. */
const WARNING_REFRESH_MS = 60_000;

/** The hub-unreachable warning on Days, or null (packages/sync/src/sync-warning.ts). */
export function useSyncWarning() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['sync', 'warning'],
    queryFn: () => loadSyncWarning(store),
    refetchInterval: WARNING_REFRESH_MS,
  });
}

/** New addresses for the hub this phone is paired with. */
export function useSaveAddresses() {
  const { store, sync } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ urls, trustLocalNetwork }: { urls: string[]; trustLocalNetwork: boolean }) =>
      saveServerUrls(store, urls, trustLocalNetwork),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      void sync.syncNow();
    },
  });
}

export function useRemoveConnection() {
  const { store, platform, sync } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => removeConnection(store, platform.secrets),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      void sync.syncNow();
    },
  });
}

export function useSyncNow() {
  const { sync } = useServices();
  return useMutation({ mutationFn: () => sync.syncNow() });
}

/** Pairs from a scanned code, then syncs: the phone gets everything already on the hub. */
export function usePair() {
  const { store, platform, sync } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ code, otherHub = false }: { code: string; otherHub?: boolean }) =>
      pairWithLink(
        {
          store,
          fetch: platform.fetch,
          secrets: platform.secrets,
          device: () => thisPhone(store),
        },
        code,
        { otherHub },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      // Pairing settles the recovery key with the hub's (ADR-0036).
      void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      void sync.syncNow();
    },
  });
}
