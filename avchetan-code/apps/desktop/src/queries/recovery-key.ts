import {
  enterRecoveryKey,
  loadRecoveryKey,
  loadRecoveryState,
  markRecoveryKeySaved,
  type RecoveryKey,
} from '@avchetan/sync';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../services-context';

/** What this PC should do about its recovery key (ADR-0036). */
export const recoveryStateQuery = ['recovery', 'state'] as const;

export function useRecoveryState() {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: recoveryStateQuery,
    queryFn: () => loadRecoveryState({ store, secrets: platform.secrets }),
    // The dock makes the key; this window may have been open before it did.
    refetchOnWindowFocus: 'always',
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
    refetchOnWindowFocus: 'always',
  });
}

/**
 * Whether this PC's database is encrypted (security spec §13). Under the state's key: a key
 * entered or taken from the hub changes the answer (and Rust re-keeps the database key's copy).
 */
export function useDbEncryption() {
  const { platform } = useServices();
  return useQuery({
    queryKey: [...recoveryStateQuery, 'db-encryption'],
    queryFn: () => platform.files.encryptionStatus(),
    refetchOnWindowFocus: 'always',
  });
}

/** The key itself, only for the screen that shows it once (no Windows Hello there). */
export function useNewRecoveryKey(enabled: boolean) {
  const { platform } = useServices();
  return useQuery({
    queryKey: ['recovery', 'new-key'],
    queryFn: () => loadRecoveryKey(platform.secrets),
    enabled,
    // Never kept in the cache once the screen is gone.
    gcTime: 0,
  });
}

/** *I've saved it*. */
export function useMarkRecoveryKeySaved() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markRecoveryKeySaved({ store, secrets: platform.secrets }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recoveryStateQuery }),
  });
}

export type ShownKey = { kind: 'shown'; key: RecoveryKey } | { kind: 'refused' } | { kind: 'none' };

/**
 * **Show recovery key** in Your data: Windows Hello first whenever it is set up, with the app
 * lock on or off (decided 2026-12-04); a PC without it shows the key after the button alone.
 */
export function useShowRecoveryKey() {
  const { platform } = useServices();
  return useMutation({
    mutationFn: async (): Promise<ShownKey> => {
      if (await platform.lock.available()) {
        const outcome = await platform.lock.confirm('Show your Avchetan recovery key');
        // `unavailable`: Hello was turned off since; the button alone is the check then.
        if (outcome !== 'verified' && outcome !== 'unavailable') return { kind: 'refused' };
      }
      const key = await loadRecoveryKey(platform.secrets);
      return key ? { kind: 'shown', key } : { kind: 'none' };
    },
  });
}

/** A key typed or pasted for a PC whose hub already has one. */
export function useEnterRecoveryKey() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => enterRecoveryKey({ store, secrets: platform.secrets }, text),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recoveryStateQuery }),
  });
}

export function useCopyPrivate() {
  const { platform } = useServices();
  return useMutation({ mutationFn: (text: string) => platform.files.copyPrivate(text) });
}

export function useSaveRecoveryKeyFile() {
  const { platform } = useServices();
  return useMutation({ mutationFn: (text: string) => platform.files.saveRecoveryKey(text) });
}
