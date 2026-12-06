import { createLogger } from '@avchetan/shared';
import {
  describeSync,
  hubDot,
  isPaired,
  loadPairingLink,
  loadServerStatus,
  loadServerUrls,
  loadSyncStatus,
  loadSyncWarning,
  pairWithLink,
  pairWithSetupSecret,
  removeConnection,
  removeHubDevice,
  saveServerUrls,
} from '@avchetan/sync';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emitAppEvent } from '../native/events';
import { thisPc } from '../services/sync';
import { useServices } from '../services-context';
import { recoveryStateQuery } from './recovery-key';

const log = createLogger('queries');

/** Keyed by the `settings` table so a change in one window refreshes the other. */
const connectionQuery = ['settings', 'sync.connection'] as const;
/** The dock does the syncing, so this window checks how it went. */
const STATUS_REFRESH_MS = 5_000;

/** The dock syncs when it hears that settings changed. */
export const askDockToSync = () =>
  emitAppEvent('logs:changed', { tables: ['settings'] }).catch(() =>
    log.warn('could not announce setting change'),
  );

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

/** New addresses for the hub this PC is paired with. */
export function useSaveAddresses() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ urls, trustLocalNetwork }: { urls: string[]; trustLocalNetwork: boolean }) =>
      saveServerUrls(store, urls, trustLocalNetwork),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      // Pairing settles the recovery key with the hub's (ADR-0036).
      void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      void askDockToSync();
    },
  });
}

/**
 * Pairs this PC with a hub in Docker or a server in the cloud: its address, the server key from
 * its setup guide and its setup secret (security spec §2, §4).
 */
export function usePairWithServer() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (server: {
      url: string;
      hubPublicKey: string;
      secret: string;
      trustLocalNetwork: boolean;
    }) =>
      pairWithSetupSecret(
        {
          store,
          fetch: platform.fetchForNow,
          secrets: platform.secrets,
          device: () => thisPc(store),
        },
        server,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      // Pairing settles the recovery key with the hub's (ADR-0036).
      void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      void askDockToSync();
    },
  });
}

/**
 * Pairs this PC with a pairing code copied as text from a PC already paired with the hub: the way
 * a second PC joins a hub that runs in the desktop app (security spec §4).
 */
export function usePairWithCode() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ code, otherHub = false }: { code: string; otherHub?: boolean }) =>
      pairWithLink(
        {
          store,
          fetch: platform.fetchForNow,
          secrets: platform.secrets,
          device: () => thisPc(store),
        },
        code,
        { otherHub },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      // Pairing settles the recovery key with the hub's (ADR-0036).
      void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      void askDockToSync();
    },
  });
}

export function useRemoveConnection() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => removeConnection(store, platform.secrets),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: connectionQuery });
      // Pairing settles the recovery key with the hub's (ADR-0036).
      void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      void askDockToSync();
    },
  });
}

export function useSyncNow() {
  return useMutation({ mutationFn: askDockToSync });
}

/** Made on demand and kept only in memory: the code in it works once, for 10 minutes. */
export function usePairingCode() {
  const { store, platform } = useServices();
  return useMutation({
    mutationFn: () => loadPairingLink({ store, fetch: platform.fetch, secrets: platform.secrets }),
  });
}

/** The hub's answer to `/v2/status`; the Home Hub checklist reads the same query. */
const serverStatusQuery = ['sync', 'server-status'] as const;

/** The devices paired with the hub, for Settings → Hub & sync → Devices (security spec §5). */
export function useHubDevices(enabled: boolean) {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: serverStatusQuery,
    queryFn: () => loadServerStatus({ store, fetch: platform.fetch, secrets: platform.secrets }),
    enabled,
    select: (status) => ({
      // The server's own device organizes for the hub: it isn't one you can remove.
      devices: status.devices.filter((device) => device.platform !== 'server'),
      thisDevice: store.deviceId,
    }),
  });
}

export function useRemoveHubDevice() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (deviceId: string) =>
      removeHubDevice({ store, fetch: platform.fetch, secrets: platform.secrets }, deviceId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: serverStatusQuery }),
  });
}

/** How often the capture box's status line reads again (it also refreshes on every change). */
const DOCK_STATUS_REFRESH_MS = 30_000;

/**
 * The capture box's status line (docs/product/capture-box-redesign.md#7-status-line), from local
 * data only: tasks due today, entries waiting to be sent, and the hub dot. Keyed under `days`, so
 * a new entry or task refreshes it.
 */
export function useDockStatus(today: string) {
  const { store } = useServices();
  return useQuery({
    queryKey: ['days', 'dock-status', today],
    queryFn: async () => {
      const [groups, waiting, status, lastSyncedAt] = await Promise.all([
        store.queries.taskGroupCounts(store.db, today),
        store.sync.waitingEntries(),
        loadSyncStatus(store),
        store.sync.getState('last_pull_at'),
      ]);
      return {
        dueToday: groups.today,
        waitingToSend: waiting.count,
        dot: hubDot(status),
        statusText: describeSync(status).text,
        lastSyncedAt: lastSyncedAt || null,
      };
    },
    refetchInterval: DOCK_STATUS_REFRESH_MS,
  });
}
