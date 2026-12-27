import {
  checkForNewVersion,
  hideNewVersion,
  loadNewVersion,
  NEW_VERSION_CHECK_SETTING,
  setNewVersionCheck,
} from '@avchetan/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getVersion } from '@tauri-apps/api/app';
import { isSetupDone } from '../services/first-run';
import { useServices } from '../services-context';
import { useToday } from './days';

/** Every read below starts with this; setup's end refreshes them. */
export const UPDATES_KEY = ['updates'] as const;

export function useInstalledVersion() {
  return useQuery({ queryKey: ['native', 'version'], queryFn: getVersion });
}

/**
 * The version newer than this one, if any (docs/product/phone-screen-time.md §7). Shows what is
 * already known at once; the day's check runs beside it, after setup, where it can be turned off.
 */
export function useNewVersion() {
  const { store, platform } = useServices();
  const today = useToday();
  const client = useQueryClient();
  const installed = useInstalledVersion().data ?? null;
  useQuery({
    queryKey: [...UPDATES_KEY, 'check', today],
    queryFn: async () => {
      if (!(await isSetupDone(store))) return false;
      const asked = await checkForNewVersion({ store, fetch: platform.fetch, today });
      if (asked) void client.invalidateQueries({ queryKey: [...UPDATES_KEY, 'known'] });
      return asked;
    },
  });
  return useQuery({
    queryKey: [...UPDATES_KEY, 'known', installed],
    enabled: installed !== null,
    queryFn: () => loadNewVersion(store, installed ?? ''),
  });
}

export function useHideNewVersion() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (version: string) => hideNewVersion(store, version),
    onSuccess: () => client.invalidateQueries({ queryKey: UPDATES_KEY }),
  });
}

export function useNewVersionCheck() {
  const { store } = useServices();
  return useQuery({
    queryKey: [...UPDATES_KEY, 'setting'],
    queryFn: () => NEW_VERSION_CHECK_SETTING.load(store.db),
  });
}

/** Turning it on checks at once, if today's check hasn't been made. */
export function useSetNewVersionCheck() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => setNewVersionCheck(store, on),
    onSuccess: () => client.invalidateQueries({ queryKey: UPDATES_KEY }),
  });
}
