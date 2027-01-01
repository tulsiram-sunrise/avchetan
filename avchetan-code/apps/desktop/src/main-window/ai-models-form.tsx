import { type LlmProvider, MODEL_PRESETS, type ModelSlot, PROVIDER_ADAPTERS } from '@avchetan/core';
import { describeError, toAppError } from '@avchetan/shared';
import { useState } from 'react';
import { HelpLink } from '../help-link';
import { useHasApiKey, useRemoveApiKey, useSaveModel, useTestModel } from '../queries/ai-models';
import { AskFirst } from './buttons';

/** This PC's own models: provider, model and key for organizing and for answers. */

/** Offered in this order: free and private-friendly first. */
const PROVIDERS: readonly LlmProvider[] = [
  'groq',
  'ollama',
  'google',
  'openai',
  'anthropic',
  'openai_compatible',
];

const SLOTS = {
  extraction: {
    title: 'Organizing entries',
    hint: 'This model turns each entry into activities, tasks and tags.',
    after: 'Saving starts organizing your waiting entries with this model.',
    presetField: 'extractionModel',
  },
  analysis: {
    title: 'Answering questions',
    hint: 'This model answers when you type ? in the capture box. Until you choose one, the model above answers.',
    after: 'Questions go to this model, along with the entries it needs to answer them.',
    presetField: 'analysisModel',
  },
} as const;

const suggestedModel = (provider: LlmProvider, slot: ModelSlot) =>
  MODEL_PRESETS.find((preset) => preset.provider === provider)?.[SLOTS[slot].presetField] ?? '';

/** Where your words go with this provider, for what this model does. */
function whereItGoes(provider: LlmProvider, slot: ModelSlot): string {
  const { local, needsBaseUrl, label } = PROVIDER_ADAPTERS[provider];
  const organizes = slot === 'extraction';
  if (local) {
    const what = organizes ? 'an entry' : 'an answer';
    return `Your entries stay on this PC. On a PC without a graphics card, ${what} can take up to a minute.`;
  }
  const to = needsBaseUrl ? 'the service at this address' : label;
  return organizes
    ? `Your entries are sent to ${to} to be organized.`
    : `Your questions, and the entries needed to answer them, are sent to ${to}.`;
}

const fieldClass = 'rounded-lg border border-line bg-surface-raised px-3 py-1.5 text-sm';

export function AiModelsForm(props: {
  slot: ModelSlot;
  /** Chosen at first when nothing is saved: what was found on this PC. */
  suggested?: { provider: LlmProvider; model: string } | undefined;
  savedProvider: LlmProvider | undefined;
  savedModel: string | undefined;
  savedBaseUrl: string | undefined;
  /** The last Save worked, and nothing was changed since. */
  justSaved: boolean;
  onSavedChange: (saved: boolean) => void;
}) {
  const [provider, setProvider] = useState<LlmProvider>(
    props.savedProvider ?? props.suggested?.provider ?? 'groq',
  );
  const [model, setModel] = useState(
    props.savedModel ?? props.suggested?.model ?? suggestedModel(provider, props.slot),
  );
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(props.savedBaseUrl ?? '');
  const adapter = PROVIDER_ADAPTERS[provider];
  const details = SLOTS[props.slot];

  const hasKey = useHasApiKey(provider);
  const removeKey = useRemoveApiKey(provider);
  const test = useTestModel();
  const save = useSaveModel(props.slot);

  const address = baseUrl.trim().replace(/\/+$/, '');
  const draft = {
    config: {
      provider,
      model: model.trim(),
      ...(adapter.needsBaseUrl ? { baseUrl: address } : {}),
    },
    apiKey,
  };
  const needsKey = adapter.requiresApiKey && !hasKey.data && !apiKey.trim();
  const ready = model.trim().length > 0 && !needsKey && (!adapter.needsBaseUrl || address !== '');
  const takesKey = adapter.requiresApiKey || adapter.optionalApiKey === true;
  const busy = test.isPending || save.isPending;
  const unchanged =
    provider === props.savedProvider &&
    model.trim() === props.savedModel &&
    (!adapter.needsBaseUrl || address === (props.savedBaseUrl ?? '')) &&
    !apiKey.trim();

  function reset() {
    test.reset();
    save.reset();
    props.onSavedChange(false);
  }

  function chooseProvider(next: LlmProvider) {
    reset();
    setProvider(next);
    setModel(
      next === props.savedProvider ? (props.savedModel ?? '') : suggestedModel(next, props.slot),
    );
    setApiKey('');
    setBaseUrl(next === props.savedProvider ? (props.savedBaseUrl ?? '') : '');
  }

  const failure = test.error ?? save.error ?? removeKey.error;
  const failedCode = failure ? toAppError(failure).code : null;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-medium">{details.title}</h3>
        <p className="text-sm text-ink-muted">{details.hint}</p>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Provider
        <select
          className={`${fieldClass} w-56`}
          value={provider}
          onChange={(event) => chooseProvider(event.target.value as LlmProvider)}
        >
          {PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {PROVIDER_ADAPTERS[id].label}
              {PROVIDER_ADAPTERS[id].preview ? ' (Preview)' : ''}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Model
        <input
          className={fieldClass}
          list={`model-suggestions-${props.slot}`}
          value={model}
          onChange={(event) => {
            reset();
            setModel(event.target.value);
          }}
          spellCheck={false}
        />
        <datalist id={`model-suggestions-${props.slot}`}>
          {MODEL_PRESETS.filter((preset) => preset.provider === provider).map((preset) => (
            <option key={preset.id} value={preset[details.presetField]}>
              {preset.label}
            </option>
          ))}
        </datalist>
      </label>

      {adapter.needsBaseUrl ? (
        <label className="flex flex-col gap-1 text-sm">
          Address
          <input
            className={fieldClass}
            value={baseUrl}
            onChange={(event) => {
              reset();
              setBaseUrl(event.target.value);
            }}
            placeholder="https://openrouter.ai/api/v1"
            spellCheck={false}
          />
          <span className="text-ink-muted">
            The service's OpenAI-compatible address, usually ending in /v1. On this PC,
            http://localhost works too.
          </span>
        </label>
      ) : null}

      {takesKey ? (
        <label className="flex flex-col gap-1 text-sm">
          {adapter.requiresApiKey ? 'API key' : 'API key (if the service needs one)'}
          <input
            className={fieldClass}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => {
              reset();
              setApiKey(event.target.value);
            }}
            placeholder={hasKey.data ? 'Saved. Paste a new key to replace it' : 'Paste your key'}
          />
          <span className="text-ink-muted">Kept in Windows Credential Manager on this PC.</span>
        </label>
      ) : null}

      <p className="text-sm text-ink-muted">{whereItGoes(provider, props.slot)}</p>

      {adapter.preview ? (
        <p role="note" className="text-sm text-ink-muted">
          Preview: Avchetan hasn't been tried with this provider using a real key yet. Click
          <strong> Test</strong> first, and report a problem if it doesn't work.
        </p>
      ) : null}

      {adapter.freeTierUsesContent ? (
        <p role="note" className="text-sm text-danger">
          On the free tier, Google can use what you send to improve its products, people may read
          it, and its terms say not to send personal information. Use a paid plan, or choose Groq or
          Ollama for real entries.
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-lg border border-line px-3 py-1.5 text-sm disabled:opacity-50"
          disabled={!ready || busy}
          onClick={() => {
            reset();
            test.mutate(draft);
          }}
        >
          {test.isPending ? 'Testing…' : 'Test'}
        </button>
        <button
          type="button"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!ready || busy || unchanged}
          onClick={() => {
            reset();
            // The promise, not mutate's callback: that one is skipped once the form remounts.
            save.mutateAsync(draft).then(
              () => {
                setApiKey('');
                props.onSavedChange(true);
              },
              // Shown from save.error below.
              () => undefined,
            );
          }}
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
        {takesKey && hasKey.data ? (
          <AskFirst
            button="Remove key"
            question={`Remove this key from this PC? To use ${adapter.label} again, you paste it again.`}
            action="Remove key"
            disabled={busy || removeKey.isPending}
            onConfirm={() => removeKey.mutate()}
          />
        ) : null}
      </div>

      <p className="text-sm text-ink-muted">{details.after}</p>

      {test.isSuccess ? (
        <p role="status" className="text-sm">
          It works. The model answered in {(test.data.latencyMs / 1000).toFixed(1)} s.
        </p>
      ) : null}
      {save.isSuccess || props.justSaved ? (
        <p role="status" className="text-sm">
          Saved.
        </p>
      ) : null}
      {failedCode && failure ? (
        <p role="alert" className="text-sm text-danger">
          {describeError(toAppError(failure)).message}. <HelpLink code={failedCode} />
        </p>
      ) : null}
    </div>
  );
}
