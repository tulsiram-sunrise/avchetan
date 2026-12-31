import { loadShortcuts, loadTaught, runWrite } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import type { AppServices } from '../app-services';
import { refreshAll } from '../query-client';
import { pageName } from '../services/open-places';
import { writeContext } from '../services/writes';
import { useServices } from '../services-context';
import { useAction } from './entries';

/** Commands and shortcuts taught on the PC (docs/product/teach-avchetan.md). */

export function useRecipes(enabled: boolean) {
  const { store } = useServices();
  return useQuery({
    queryKey: ['recipes', 'all'],
    queryFn: () => store.repos.recipes.list(store.db),
    enabled,
  });
}

/** The shortcuts that are on and can run. */
export function useShortcuts() {
  const { store } = useServices();
  return useQuery({ queryKey: ['recipes', 'shortcuts'], queryFn: () => loadShortcuts(store) });
}

/** The list under More → Settings → Taught. */
export function useTaught() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['recipes', 'taught'],
    queryFn: () => loadTaught(store, pageName, ' on your PC'),
  });
}

export const useSetTaughtEnabled = () => useAction('recipe.setEnabled');

/** Not a hook: it runs when the undo message times out, after the row may have gone. */
export async function deleteTaughtNow(services: AppServices, id: string): Promise<void> {
  await runWrite(writeContext(services.store), 'recipe.remove', { id });
  refreshAll();
  services.sync.schedule();
}
