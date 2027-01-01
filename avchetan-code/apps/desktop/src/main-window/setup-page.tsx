import { listOllamaModels } from '@avchetan/core';
import { createLogger, toAppError } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { UPDATES_KEY } from '../queries/new-version';
import { recoveryStateQuery } from '../queries/recovery-key';
import { finishSetup, type SetupMode } from '../services/first-run';
import { prepareRecoveryKey } from '../services/recovery-key';
import { useServices } from '../services-context';
import { AiModelsSetting } from './ai-models-setting';
import { useAppLockSetting, useChangeAppLock, useHelloAvailable } from './app-lock-setting';
import { MainButton } from './buttons';
import { ChooseLook } from './choose-look';
import { HUB_STATUS_KEY } from './hub-encryption';
import { HubSetting } from './hub-setting';
import { NewVersionSwitch } from './new-version';
import { SyncSetting } from './sync-setting';
import { ActionError, QuietButton } from './ui';

const log = createLogger('setup');

const CHOICES: { mode: SetupMode; title: string; consequence: string }[] = [
  {
    mode: 'standalone',
    title: 'Just this PC',
    consequence: 'Your entries stay on this PC, and nothing syncs.',
  },
  {
    mode: 'hub',
    title: 'Home Hub on this PC',
    consequence:
      'This PC keeps everyone’s entries and runs the AI, and your phone syncs with it. With AI on this PC, nothing leaves your home.',
  },
  {
    mode: 'connect',
    title: 'Connect to my hub or server',
    consequence: 'This PC syncs with a hub on another PC, or a cloud server you set up.',
  },
];

/** The optional app lock step: shown only when Windows Hello is set up (app-lock.md). */
function LockOffer() {
  const setting = useAppLockSetting();
  const available = useHelloAvailable();
  const { change, message } = useChangeAppLock();
  if (available.data !== true || !setting.data) return null;
  if (setting.data.enabled) {
    return <p className="text-sm text-ink-muted">🔒 The app lock is on.</p>;
  }
  const current = setting.data;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm">
        Lock Avchetan with Windows Hello? Your entries then need your PIN, fingerprint or face; the
        capture box still works. Optional: you can change it later in Settings → Privacy.
      </p>
      <div>
        <QuietButton
          disabled={change.isPending}
          onClick={() => change.mutate({ ...current, enabled: true })}
        >
          Turn on the app lock
        </QuietButton>
      </div>
      {message ? <p className="text-sm text-danger">{message}</p> : null}
      <ActionError errors={[change.error]} />
    </div>
  );
}

function Step(props: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold">{props.title}</h1>
        <p className="text-sm text-ink-muted">{props.intro}</p>
      </div>
      {props.children}
    </div>
  );
}

/** The first-run wizard (docs/conventions/onboarding-and-user-docs.md#onboarding-rules). */
export function SetupPage(props: { onDone: () => void }) {
  const { store, platform } = useServices();
  const [mode, setMode] = useState<SetupMode | null>(null);
  const [looked, setLooked] = useState(false);
  const ollama = useQuery({
    queryKey: ['ollama', 'models'],
    queryFn: () => listOllamaModels(platform.fetch),
  });
  // Shares the hub setting's query, which keeps it fresh.
  const hub = useQuery({
    queryKey: HUB_STATUS_KEY,
    queryFn: () => platform.hub.status(),
    enabled: mode === 'hub',
  });
  const hubOff = mode === 'hub' && hub.data?.phase === 'off';
  const queryClient = useQueryClient();
  const finish = useMutation({
    mutationFn: async (chosen: SetupMode | null) => {
      await finishSetup(store, chosen);
      // A PC on its own makes its recovery key now; it is shown once next (ADR-0036). Setup is
      // done either way: the dock tries again at the next start.
      await prepareRecoveryKey({
        store,
        secrets: platform.secrets,
        fetch: platform.fetch,
        hub: platform.hub,
      }).catch((error: unknown) =>
        log.warn('could not prepare the recovery key', { code: toAppError(error).code }),
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
      // Setup is done, so the day's check for a new version may run.
      await queryClient.invalidateQueries({ queryKey: UPDATES_KEY });
      props.onDone();
    },
  });

  const footer = (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      {hubOff ? (
        <p className="text-sm text-ink-muted">
          The hub is off, so your phone can't sync yet. Turn it on above, or finish now and turn it
          on later in Settings → Hub & sync → Home Hub on this PC.
        </p>
      ) : null}
      <LockOffer />
      <NewVersionSwitch />
      <div className="flex gap-2">
        <QuietButton onClick={() => setMode(null)}>Back</QuietButton>
        <MainButton disabled={finish.isPending} onClick={() => finish.mutate(mode)}>
          {hubOff ? 'Finish without the hub' : 'Finish'}
        </MainButton>
      </div>
      <ActionError errors={[finish.error]} />
    </div>
  );

  if (!looked) return <ChooseLook onNext={() => setLooked(true)} />;
  if (mode === 'standalone') {
    return (
      <Step
        title="Choose the AI that organizes your entries"
        intro="It turns what you type into activities, tasks and tags. You can also do this later in Settings."
      >
        <AiModelsSetting />
        {footer}
      </Step>
    );
  }
  if (mode === 'hub') {
    return (
      <Step
        title="Set up the Home Hub"
        intro="Choose the AI models, turn the hub on, then work down the checklist until every line has a ✓. The last line pairs your phone."
      >
        <HubSetting />
        {footer}
      </Step>
    );
  }
  if (mode === 'connect') {
    return (
      <Step
        title="Connect to your hub or server"
        intro="On the PC that runs the hub, or in your cloud server's settings, find its address and sync token, and enter them here."
      >
        <SyncSetting />
        {footer}
      </Step>
    );
  }

  return (
    <Step
      title="Welcome to Avchetan"
      intro="How do you want to use it? You can change this later in Settings."
    >
      <ul className="flex flex-col gap-3">
        {CHOICES.map((choice) => (
          <li key={choice.mode}>
            <button
              type="button"
              className="flex w-full flex-col gap-1 rounded-lg border border-line p-4 text-left hover:bg-surface-raised"
              onClick={() => setMode(choice.mode)}
            >
              <span className="font-medium">{choice.title}</span>
              <span className="text-sm text-ink-muted">{choice.consequence}</span>
              {choice.mode === 'hub' && ollama.data?.running ? (
                <span className="text-sm text-accent">Ollama is installed on this PC.</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      <div>
        <QuietButton disabled={finish.isPending} onClick={() => finish.mutate(null)}>
          Skip, I’ll do it later
        </QuietButton>
      </div>
      <ActionError errors={[finish.error]} />
    </Step>
  );
}
