import { createLogger } from '@avchetan/shared';
import {
  enterRecoveryKey,
  loadAllRecoveryKeys,
  loadRecoveryKey,
  loadRecoveryState,
  markRecoveryKeySaved,
  type RecoveryKey,
} from '@avchetan/sync';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { makeNewKeyOnThisPc, newKeyWay } from '../services/recovery-key';
import { useServices } from '../services-context';

const log = createLogger('recovery-key');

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

/**
 * Whether the key shown once replaces an older one (ADR-0037), which changes what the screen says.
 * Only the yes or no is cached.
 */
export function useKeyReplacesOlder(enabled: boolean) {
  const { platform } = useServices();
  return useQuery({
    queryKey: [...recoveryStateQuery, 'replaces-older'],
    queryFn: async () => (await loadAllRecoveryKeys(platform.secrets)).length > 1,
    enabled,
  });
}

/** How this PC can make a new recovery key: through its hub, with no hub, or not at all. */
export function useNewKeyWay() {
  const { store, platform } = useServices();
  return useQuery({
    queryKey: [...recoveryStateQuery, 'new-key-way'],
    queryFn: () =>
      newKeyWay({ store, secrets: platform.secrets, fetch: platform.fetch, hub: platform.hub }),
  });
}

export type MadeKey = 'made' | 'refused';

/**
 * **Make a new recovery key** (answers spec §1): Windows Hello first whenever it is set up, as
 * **Show recovery key**. Once made, this PC's database key copy follows the new key, and the
 * state turns to `show_once`, which shows the key full screen.
 */
export function useMakeNewRecoveryKey() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<MadeKey> => {
      if (await platform.lock.available()) {
        const outcome = await platform.lock.confirm('Make a new Avchetan recovery key');
        if (outcome !== 'verified' && outcome !== 'unavailable') return 'refused';
      }
      await makeNewKeyOnThisPc({
        store,
        secrets: platform.secrets,
        fetch: platform.fetch,
        hub: platform.hub,
      });
      // Keeps the database key's copy encrypted to the new key (db_crypt.rs); the next start
      // does it too if this fails.
      await platform.files
        .encryptionStatus()
        .catch(() => log.warn('could not check the database encryption'));
      return 'made';
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: recoveryStateQuery }),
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
