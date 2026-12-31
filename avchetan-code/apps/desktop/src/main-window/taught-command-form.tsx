import { type CommandCheck, type CommandDraft, checkCommand, newStep } from '@avchetan/core';
import { type CommandBody, MAX_RECIPE_STEPS, type RecipeStep } from '@avchetan/shared';
import { useState } from 'react';
import { useAction } from '../queries/organize';
import { fieldLabelClass, Problem, TaughtForm } from './taught-form';
import { StepFields } from './taught-step-fields';
import { fieldClass, QuietButton } from './ui';

/** Making or changing a command by hand (docs/product/teach-avchetan.md §3). */
export function CommandForm(props: {
  current?: { id: string; name: string; body: CommandBody };
  onDone: () => void;
}) {
  const { current } = props;
  const save = useAction('recipe.save');
  const [draft, setDraft] = useState<CommandDraft>(() => ({
    name: current?.name ?? '',
    steps: current?.body.steps ?? [newStep('log')],
  }));
  const [failed, setFailed] = useState<Extract<CommandCheck, { ok: false }> | null>(null);
  const change = (patch: Partial<CommandDraft>) => {
    setDraft((old) => ({ ...old, ...patch }));
    setFailed(null);
  };
  const submit = () => {
    const checked = checkCommand(draft);
    if (!checked.ok) return setFailed(checked);
    const { name, body } = checked;
    save.mutate(
      { recipe: { kind: 'command', name, body }, ...(current ? { replaces: current.id } : {}) },
      { onSuccess: props.onDone },
    );
  };

  return (
    <TaughtForm
      label={current ? `Change /${current.name}` : 'New command'}
      saving={save.isPending}
      error={save.error}
      onSave={submit}
      onCancel={props.onDone}
    >
      <div>
        <label className={fieldLabelClass}>
          Name, typed after / in the capture box
          <input
            className={`${fieldClass} w-56`}
            value={draft.name}
            placeholder="leaving"
            // biome-ignore lint/a11y/noAutofocus: the user just asked for this form
            autoFocus
            onChange={(event) => change({ name: event.target.value.replace(/^\//, '') })}
          />
        </label>
        <Problem text={failed?.name} />
      </div>
      <StepList
        steps={draft.steps}
        problems={failed?.steps ?? {}}
        onChange={(steps) => change({ steps })}
      />
      <Problem text={failed?.list} />
      <p className="text-xs text-ink-muted">
        Write <code>{'{words}'}</code> in a step to put in what you type after the name: with{' '}
        <code>{'Called {words}'}</code>, <code>/called Asha</code> logs “Called Asha”.
      </p>
    </TaughtForm>
  );
}

function StepList(props: {
  steps: readonly RecipeStep[];
  problems: Record<number, string>;
  onChange: (steps: RecipeStep[]) => void;
}) {
  const { steps, problems, onChange } = props;
  const moveUp = (index: number) => {
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(index - 1, 0, moved);
    onChange(next);
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1">Steps, done in this order</legend>
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => {
          const label = `Step ${index + 1}`;
          return (
            // Steps have no ID; every field shows the step's own value, so moving one is safe.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={index} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-4 text-ink-muted">{index + 1}.</span>
                <StepFields
                  step={step}
                  label={label}
                  onChange={(next) => onChange(steps.map((old, i) => (i === index ? next : old)))}
                />
                <QuietButton
                  label={`Move ${label} up`}
                  disabled={index === 0}
                  onClick={() => moveUp(index)}
                >
                  ↑
                </QuietButton>
                <QuietButton
                  label={`Remove ${label}`}
                  onClick={() => onChange(steps.filter((_, i) => i !== index))}
                >
                  Remove
                </QuietButton>
              </div>
              <Problem text={problems[index]} />
            </li>
          );
        })}
      </ol>
      <div>
        <QuietButton
          disabled={steps.length >= MAX_RECIPE_STEPS}
          onClick={() => onChange([...steps, newStep('log')])}
        >
          Add a step
        </QuietButton>
      </div>
    </fieldset>
  );
}
