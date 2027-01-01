import { MODEL_PRESETS, type ModelPreset } from '@avchetan/core';
import { toAppError } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { HelpLink } from '../help-link';
import type { HubStatus } from '../native/hub';
import { askDockToSync } from '../queries/sync';
import {
  type HubImport,
  hubModels,
  hubOllamaModels,
  presetOf,
  turnOffHub,
  turnOnHub,
} from '../services/hub';
import { useServices } from '../services-context';
import { MainButton } from './buttons';
import { HubBackups } from './hub-backups';
import { HubChecklist } from './hub-checklist';
import { HUB_STATUS_KEY, HubDataRow, HubLocked } from './hub-encryption';
import { HubImportChoice } from './hub-import';
import { HubNearby } from './hub-nearby';
import { HubPort } from './hub-port';
import { ActionError, fieldClass, QuietButton } from './ui';

const LOCKED = 'hub_data_needs_recovery_key';

function statusText(status: HubStatus): string {
  if (status.data?.kind === 'encrypting') return "Encrypting your hub's data…";
  switch (status.phase) {
    case 'off':
      return 'Off.';
    case 'starting':
      return status.hasData
        ? 'Starting…'
        : 'Starting… The first start takes about 15 seconds while it sets up its database.';
    case 'running':
      return `Running on port ${status.config.port}. Your phone can sync with this PC.`;
    case 'restarting':
      return `It stopped unexpectedly, so Avchetan is starting it again (restart ${status.restarts}).`;
    case 'failed':
      return status.error === 'hub_port_in_use'
        ? `Couldn't start: another program is using port ${status.config.port}, such as a hub you started by hand.`
        : "Couldn't start the hub.";
  }
}

/** The set of models the hub ran with before it was turned off; a new hub has none. */
const lastPresetId = (status: HubStatus | undefined) =>
  (status && presetOf(status.config)?.id) ?? '';

/** What Ollama must have: for the hub that runs, or for the chosen set. */
function ollamaModelsOf(running: HubStatus | undefined, chosen: ModelPreset | undefined) {
  if (running) return hubOllamaModels(running.config);
  return chosen ? hubOllamaModels(hubModels(chosen)) : [];
}

/** Runs the Home Hub inside this app (docs/user-guide/setup-home-hub.md). */
export function HubSetting() {
  const services = useServices();
  const { hub, secrets } = services.platform;
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: HUB_STATUS_KEY,
    queryFn: () => hub.status(),
    refetchInterval: (query) =>
      query.state.data?.phase === 'starting' || query.state.data?.phase === 'restarting'
        ? 1_000
        : 5_000,
  });
  const [picked, setPicked] = useState('');
  const presetId = picked || lastPresetId(status.data);
  const [importFrom, setImportFrom] = useState<HubImport | null>(null);
  const onChanged = (next: HubStatus) => queryClient.setQueryData(HUB_STATUS_KEY, next);

  const turnOn = useMutation({
    mutationFn: () => {
      const preset = MODEL_PRESETS.find((p) => p.id === presetId);
      if (!preset) throw new Error('Choose the AI models first');
      return turnOnHub(
        { hub, secrets, store: services.store, fetch: services.platform.fetch },
        importFrom ? { preset, importFrom } : { preset },
      );
    },
    onSuccess: (next) => {
      setImportFrom(null);
      onChanged(next);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
  const turnOff = useMutation({ mutationFn: () => turnOffHub(hub), onSuccess: onChanged });

  const current = status.data;
  const phase = current?.phase;
  // A hub that just started doesn't know this PC yet; the first sync introduces it.
  useEffect(() => {
    if (phase === 'running') void askDockToSync();
  }, [phase]);
  const on = current ? current.phase !== 'off' : false;
  const chosen = MODEL_PRESETS.find((p) => p.id === presetId);
  const ollamaModels = ollamaModelsOf(on ? current : undefined, chosen);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Home Hub on this PC</h2>
      <p className="text-sm text-ink-muted">
        Keeps everyone’s entries on this PC and organizes them with its AI, so your phone syncs
        here. It runs while Avchetan is open, including from the tray.
      </p>
      {current ? (
        <p
          role="status"
          className={`text-sm ${current.phase === 'failed' ? 'text-danger' : 'text-ink-muted'}`}
        >
          {statusText(current)}{' '}
          {current.phase === 'failed' && current.error ? <HelpLink code={current.error} /> : null}
        </p>
      ) : null}
      {current?.error === LOCKED ? <HubLocked onChanged={onChanged} /> : null}
      {current ? <HubPort status={current} onChanged={onChanged} /> : null}
      {current ? (
        <HubChecklist
          port={current.config.port}
          ollamaModels={ollamaModels}
          running={current.phase === 'running'}
        >
          <HubDataRow status={current} />
        </HubChecklist>
      ) : null}
      <HubNearby running={phase === 'running'} />

      {current && !on ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            AI models for the hub
            <select
              className={fieldClass}
              value={presetId}
              onChange={(event) => setPicked(event.target.value)}
            >
              {/* No default: a set for a graphics card is slow on a PC without one. */}
              <option value="" disabled>
                Choose the set that fits this PC
              </option>
              {MODEL_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
          {current.hasData ? null : (
            <HubImportChoice
              chosen={importFrom}
              onChange={setImportFrom}
              needsKey={turnOn.isError && toAppError(turnOn.error).code === LOCKED}
            />
          )}
          <div>
            <MainButton disabled={!chosen || turnOn.isPending} onClick={() => turnOn.mutate()}>
              {turnOn.isPending ? 'Turning on…' : 'Turn on the hub'}
            </MainButton>
          </div>
        </>
      ) : null}

      {current && on ? (
        <>
          <div>
            <QuietButton disabled={turnOff.isPending} onClick={() => turnOff.mutate()}>
              Turn off the hub
            </QuietButton>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-ink-muted">Recent hub log</summary>
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs text-ink-muted">
              {current.logs.slice(-40).join('\n') || 'Nothing yet.'}
            </pre>
          </details>
        </>
      ) : null}
      {current ? <HubBackups hasData={current.hasData} onRestored={onChanged} /> : null}
      <ActionError errors={[turnOn.error, turnOff.error, status.error]} />
    </section>
  );
}
