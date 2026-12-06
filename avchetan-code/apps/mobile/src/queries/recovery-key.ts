import {
  enterRecoveryKey,
  loadRecoveryKey,
  markRecoveryKeySaved,
  type RecoveryKey,
} from '@avchetan/sync';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { expoDeviceLock } from '../platform/device-lock';
import { prepareRecoveryKey } from '../services/recovery-key';
import { useServices } from '../services-context';

/** What this phone should do about its recovery key (ADR-0036). */
export const recoveryStateQuery = ['recovery', 'state'] as const;

/**
 * Prepared once per start (made on a phone on its own, checked with the hub when paired), and
 * again after pairing or setup, which invalidate it.
 */
export function useRecoveryState() {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: recoveryStateQuery,
    queryFn: () => prepareRecoveryKey({ store, secrets: platform.secrets, fetch: platform.fetch }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * Whether backups wait because this device holds no recovery key (security spec §10): only the
 * yes or no is cached, never the key. Under the state's key, so whatever refreshes it refreshes
 * this too.
 */
export function useBackupsWaitForKey() {
  const { platform } = useServices();
  return useQuery({
    queryKey: [...recoveryStateQuery, 'backups-wait'],
    queryFn: async () => (await loadRecoveryKey(platform.secrets)) === null,
  });
}

/**
 * The key itself, only for the screen that shows it once, and only while it is to be shown once:
 * that screen is also reachable by a link from another app (Day 16 security review).
 */
export function useNewRecoveryKey(showOnce: boolean) {
  const { platform } = useServices();
  return useQuery({
    queryKey: ['recovery', 'new-key'],
    queryFn: () => loadRecoveryKey(platform.secrets),
    enabled: showOnce,
    gcTime: 0,
  });
}

export function useMarkRecoveryKeySaved() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markRecoveryKeySaved({ store, secrets: platform.secrets }),
    onSuccess: () => queryClient.setQueryData(recoveryStateQuery, 'ready'),
  });
}

export type ShownKey = { kind: 'shown'; key: RecoveryKey } | { kind: 'refused' } | { kind: 'none' };

/**
 * **Show recovery key**: the phone's fingerprint, face or screen lock first whenever one is set
 * up, with the app lock on or off (decided 2026-12-04).
 */
export function useShowRecoveryKey() {
  const { platform } = useServices();
  return useMutation({
    mutationFn: async (): Promise<ShownKey> => {
      if (await expoDeviceLock.available()) {
        const outcome = await expoDeviceLock.authenticate('Show your Avchetan recovery key');
        if (outcome !== 'verified' && outcome !== 'unavailable') return { kind: 'refused' };
      }
      const key = await loadRecoveryKey(platform.secrets);
      return key ? { kind: 'shown', key } : { kind: 'none' };
    },
  });
}

export function useEnterRecoveryKey() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => enterRecoveryKey({ store, secrets: platform.secrets }, text),
    onSuccess: () => queryClient.setQueryData(recoveryStateQuery, 'ready'),
  });
}

export function useSaveRecoveryKeyFile() {
  const { platform } = useServices();
  return useMutation({ mutationFn: (text: string) => platform.files.saveRecoveryKey(text) });
}
