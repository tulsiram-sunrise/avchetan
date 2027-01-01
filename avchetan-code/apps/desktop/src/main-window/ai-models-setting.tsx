import {
  type AnalysisMode,
  type LlmMayCreate,
  listOllamaModels,
  MODEL_PRESETS,
  type ModelSlot,
  PROVIDER_ADAPTERS,
} from '@avchetan/core';
import type { ExtractionMode } from '@avchetan/db';
import { toAppError } from '@avchetan/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { HelpLink } from '../help-link';
import {
  useAnalysisMode,
  useExtractionMode,
  useHubModels,
  useSaveAnalysisMode,
  useSaveExtractionMode,
  useSlotModel,
} from '../queries/ai-models';
import { useMayCreate, useSetMayCreate } from '../queries/settings';
import { useConnection } from '../queries/sync';
import { useServices } from '../services-context';
import { AiModelsForm } from './ai-models-form';

type Choice<M extends string> = { mode: M; label: string; hint: string };

const ORGANIZE: readonly Choice<ExtractionMode>[] = [
  {
    mode: 'self',
    label: 'This PC',
    hint: 'This PC sends each entry to the model you choose below.',
  },
  {
    mode: 'delegate',
    label: 'My hub',
    hint: "Your hub organizes this PC's entries a few seconds after they sync. This PC needs no model for this.",
  },
];

const ANSWER: readonly Choice<AnalysisMode>[] = [
  {
    mode: 'self',
    label: 'This PC',
    hint: 'This PC asks the model you choose below, using the entries on this PC.',
  },
  {
    mode: 'hub',
    label: 'My hub',
    hint: 'Your hub answers with its own model, and makes the daily brief. This PC needs to reach the hub.',
  },
];

export function AiModelsSetting() {
  const connection = useConnection();
  const organize = useExtractionMode();
  const answer = useAnalysisMode();
  const saveOrganize = useSaveExtractionMode();
  const saveAnswer = useSaveAnalysisMode();
  if (!connection.isSuccess || !organize.isSuccess || !answer.isSuccess) return null;
  const connected = connection.data.urls.length > 0;
  // The choice is shown once there is a hub, or while this PC is still set to use one.
  const showChoice = connected || organize.data !== 'self' || answer.data !== 'self';

  return (
    <section className="flex flex-col gap-5">
      <h2 className="font-medium">AI models</h2>
      {showChoice ? (
        <HubChoice
          name="organize"
          title="Who organizes your entries?"
          choices={ORGANIZE}
          mode={organize.data}
          connected={connected}
          saving={saveOrganize.isPending}
          error={saveOrganize.error}
          onChoose={(mode) => saveOrganize.mutate(mode)}
        />
      ) : null}
      {organize.data === 'self' ? (
        <SlotSetting slot="extraction" />
      ) : (
        <HubModelLine job="organizing" connected={connected} />
      )}
      {showChoice ? (
        <HubChoice
          name="answer"
          title="Who answers your questions?"
          choices={ANSWER}
          mode={answer.data}
          connected={connected}
          saving={saveAnswer.isPending}
          error={saveAnswer.error}
          onChoose={(mode) => saveAnswer.mutate(mode)}
        />
      ) : null}
      {answer.data === 'self' ? (
        <SlotSetting slot="analysis" />
      ) : (
        <HubModelLine job="answers" connected={connected} />
      )}
      <NewCategoriesSetting />
    </section>
  );
}

/** "This PC" or "My hub", for one kind of AI work (as on the phone). */
function HubChoice<M extends string>(props: {
  name: string;
  title: string;
  choices: readonly Choice<M>[];
  mode: M;
  connected: boolean;
  saving: boolean;
  error: unknown;
  onChoose: (mode: M) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-sm font-medium">{props.title}</legend>
      {props.choices.map((choice) => (
        <label key={choice.mode} className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            className="mt-1"
            name={`ai-mode-${props.name}`}
            value={choice.mode}
            checked={props.mode === choice.mode}
            disabled={props.saving}
            onChange={() => props.onChoose(choice.mode)}
          />
          <span>
            {choice.label}
            <span className="block text-ink-muted">{choice.hint}</span>
          </span>
        </label>
      ))}
      {props.mode !== 'self' && !props.connected ? (
        <p role="alert" className="text-sm text-danger">
          This PC isn't connected to a hub. Set one up in Settings → Hub & sync, or choose This PC.
        </p>
      ) : null}
      {props.error ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this choice. Try again. <HelpLink code={toAppError(props.error).code} />
        </p>
      ) : null}
    </fieldset>
  );
}

/** The adapter's name for a provider the hub names, or the hub's word for one this app lacks. */
function providerName(provider: string): string {
  return Object.hasOwn(PROVIDER_ADAPTERS, provider)
    ? PROVIDER_ADAPTERS[provider as keyof typeof PROVIDER_ADAPTERS].label
    : provider;
}

/** Which of the hub's models does this job, when the hub says so. */
function HubModelLine({ job, connected }: { job: 'organizing' | 'answers'; connected: boolean }) {
  const models = useHubModels(connected);
  const model = models.data?.find((check) => check.job === job);
  if (!model) {
    return (
      <p className="text-sm text-ink-muted">
        {models.isError
          ? "Your hub's model does this. The hub can't be reached right now."
          : "Your hub's model does this."}
      </p>
    );
  }
  const provider = providerName(model.provider);
  return (
    <p className="text-sm text-ink-muted">
      Your hub does this with {model.model} ({provider}).
    </p>
  );
}

/** With no model saved yet: Ollama, when it runs on this PC and has one of the sets' models. */
function useOllamaFound(slot: ModelSlot, enabled: boolean) {
  const { platform } = useServices();
  return useQuery({
    queryKey: ['ollama', 'suggested', slot],
    enabled,
    retry: false,
    queryFn: async () => {
      // Ollama answering with an error only means there is nothing to suggest.
      const ollama = await listOllamaModels(platform.fetch).catch(
        () => ({ running: false }) as const,
      );
      if (!ollama.running) return null;
      const model = ollamaPresetModels(slot).find((each) => each && ollama.models.includes(each));
      return { provider: 'ollama' as const, model: model ?? ollamaPresetModels(slot)[0] ?? '' };
    },
  });
}

const ollamaPresetModels = (slot: ModelSlot) =>
  MODEL_PRESETS.filter((preset) => preset.provider === 'ollama').map((preset) =>
    slot === 'extraction' ? preset.extractionModel : preset.analysisModel,
  );

function SlotSetting({ slot }: { slot: ModelSlot }) {
  const saved = useSlotModel(slot);
  // Kept here: saving changes the saved model, which remounts the form below, and *Saved.*
  // has to outlive that.
  const [justSaved, setJustSaved] = useState(false);
  const found = useOllamaFound(slot, saved.isSuccess && !saved.data);
  // Remounts once loaded, so the form starts from the saved model.
  return saved.isSuccess && (saved.data || !found.isPending) ? (
    <AiModelsForm
      key={`${saved.data?.provider}:${saved.data?.model}`}
      slot={slot}
      suggested={found.data ?? undefined}
      savedProvider={saved.data?.provider}
      savedModel={saved.data?.model}
      savedBaseUrl={saved.data?.baseUrl}
      justSaved={justSaved}
      onSavedChange={setJustSaved}
    />
  ) : null;
}

const MAY_CREATE_OPTIONS: { value: LlmMayCreate; label: string }[] = [
  { value: 'auto', label: 'Add it, and mark it New for me to review' },
  { value: 'suggest', label: 'Use Other, and keep it as a suggestion' },
  { value: 'off', label: 'Use Other' },
];

function NewCategoriesSetting() {
  const current = useMayCreate();
  const change = useSetMayCreate();
  const selected = change.isPending ? change.variables : current.data;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-sm font-medium">When no category fits an entry</legend>
      {MAY_CREATE_OPTIONS.map((option) => (
        <label key={option.value} className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="may-create"
            value={option.value}
            checked={selected === option.value}
            disabled={!current.isSuccess}
            onChange={() => change.mutate(option.value)}
          />
          {option.label}
        </label>
      ))}
      {change.isError ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(change.error).code} />
        </p>
      ) : null}
    </fieldset>
  );
}
