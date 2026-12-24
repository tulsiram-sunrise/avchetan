import type { CheckRow, ModelCheck } from '@avchetan/shared';
import type { StatusResponse } from './protocol';

/** The Setup check's rows about the hub itself: its models and its organizing (setup-check.ts). */

const JOB_NAME: Record<ModelCheck['job'], string> = {
  organizing: 'organizes entries',
  answers: 'answers questions',
  search: 'searches by meaning',
};

function hubModelRow(check: ModelCheck): CheckRow {
  const id = `hub-ai-${check.job}`;
  const what = `The hub ${JOB_NAME[check.job]} with ${check.model}`;
  switch (check.readiness) {
    case 'ready':
    case 'configured':
      return { id, state: 'ok', title: what };
    case 'ollama_not_running':
      return {
        id,
        state: 'problem',
        title: "Ollama isn't running on the hub's PC",
        detail: `${what}, so that waits until Ollama runs again. Open Ollama on that PC.`,
        helpCode: 'ollama_not_running',
      };
    case 'model_missing':
      return {
        id,
        state: 'problem',
        title: `The hub's PC hasn't downloaded ${check.model}`,
        detail:
          'Open Avchetan on that PC, then Settings → Hub & sync → Home Hub on this PC → Download them.',
        helpCode: 'model_missing',
      };
    case 'no_api_key':
      return {
        id,
        state: 'problem',
        title: `The hub has no API key for ${check.provider}`,
        detail: `${what}. Add the key where the server is set up.`,
        helpCode: 'llm_auth',
      };
  }
}

/** The hub's own device failing this long, by the hub's clock, is more than a passing hiccup. */
export const SERVER_DEVICE_FAILING_MS = 15 * 60_000;

/**
 * Whether the hub keeps up with organizing (its own device, ADR-0021): its sync failing for a
 * while, or entries waiting long past the grace period. Older hubs send neither.
 */
export function hubOrganizingRows(server: StatusResponse): CheckRow[] {
  const rows: CheckRow[] = [];
  const device = server.serverDevice;
  if (
    device?.errorCode &&
    Date.parse(server.serverTime) - Date.parse(device.okAt) > SERVER_DEVICE_FAILING_MS
  ) {
    rows.push({
      id: 'hub-device',
      state: 'problem',
      title: "Your hub can't organize entries: its own sync keeps failing",
      detail: `Code: ${device.errorCode}. Restart Avchetan on the PC that runs the hub.`,
      helpCode: 'hub_not_organizing',
    });
  }
  const waitingLong = server.logs.waitingLong ?? 0;
  if (waitingLong > 0) {
    rows.push({
      id: 'hub-waiting',
      state: 'problem',
      title: `${waitingLong} ${waitingLong === 1 ? 'entry has' : 'entries have'} waited over an hour for the hub to organize`,
      detail: "Check the hub's models above, then restart Avchetan on the PC that runs the hub.",
      helpCode: 'hub_not_organizing',
    });
  }
  return rows;
}

/** The hub's own models, as a phone can't ask Ollama on the PC itself. */
export function hubModelRows(checks: readonly ModelCheck[]): CheckRow[] {
  return checks.map(hubModelRow);
}
