import { SyncError, toAppError } from '@avchetan/shared';
import { connectHub } from './find-server';
import type {
  HubCommandRequest,
  HubCommandResponse,
  HubPlanRequest,
  HubPlanResponse,
  HubTeachRequest,
  HubTeachResponse,
} from './protocol';
import type { SearchDeps } from './search';

type Hub = Awaited<ReturnType<typeof connectHub>>;

/** Asks the hub's model; a hub from before the endpoint doesn't know it. */
async function askModel<T>(deps: SearchDeps, ask: (hub: Hub) => Promise<T>): Promise<T> {
  const hub = await connectHub(deps);
  try {
    return await ask(hub);
  } catch (error) {
    if (toAppError(error).code === 'not_found') {
      throw new SyncError('hub_outdated', 'Your hub needs an update to do this', { cause: error });
    }
    throw error;
  }
}

/**
 * Asks this device's hub to read what was typed after `/` as a command, with its answers model
 * (docs/product/command-mode.md). Only the typed words and earlier confirmed readings are sent.
 */
export const requestHubCommand = (
  { store, fetch, secrets }: SearchDeps,
  request: HubCommandRequest,
): Promise<HubCommandResponse> =>
  askModel({ store, fetch, secrets }, (hub) => hub.command(request));

/** Asks the hub to turn a wish into a recipe (docs/product/teach-avchetan.md §3): only the wish is sent. */
export const requestHubTeach = (
  { store, fetch, secrets }: SearchDeps,
  request: HubTeachRequest,
): Promise<HubTeachResponse> => askModel({ store, fetch, secrets }, (hub) => hub.teach(request));

/** Has the hub read what was typed for a day plan: only the words and today's date are sent. */
export const requestHubPlan = (
  { store, fetch, secrets }: SearchDeps,
  request: HubPlanRequest,
): Promise<HubPlanResponse> => askModel({ store, fetch, secrets }, (hub) => hub.plan(request));
