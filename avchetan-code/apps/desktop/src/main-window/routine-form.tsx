import {
  draftFromRule,
  newRuleDraft,
  type RuleDraft,
  ruleFromDraft,
  type ScheduleFields,
} from '@avchetan/core';
import { type Routine, routineHoldsTasks, routineRule } from '@avchetan/db/sqlite';
import { describeRepeatRule, isValidLocalTime } from '@avchetan/shared';
import { useState } from 'react';
import { useToday } from '../queries/days';
import { useAction } from '../queries/organize';
import { RuleEditor } from './rule-editor';
import { ActionError, fieldClass, QuietButton } from './ui';

export type RoutineKind = 'assumed' | 'confirm';

type FormState = {
  title: string;
  kind: RoutineKind;
  rule: RuleDraft;
  timed: boolean;
  windowStart: string;
  windowEnd: string;
  /** *Tasks can go here*, for the day planner (docs/product/day-planner.md#free-hours). */
  holdsTasks: boolean;
};

/** What the form starts from; a new routine gives nothing. */
type Initial = Partial<Omit<ScheduleFields, 'repeatRule'>> & {
  repeatRule?: ScheduleFields['repeatRule'] | null;
};

function formFor(initial: Initial, today: string): FormState {
  const { repeatRule } = initial;
  return {
    title: initial.title ?? '',
    kind: initial.kind ?? 'confirm',
    rule: repeatRule ? draftFromRule(repeatRule) : newRuleDraft(today),
    timed: Boolean(initial.windowStart),
    windowStart: initial.windowStart ?? '08:00',
    windowEnd: initial.windowEnd ?? '09:00',
    holdsTasks: initial.holdsTasks ?? false,
  };
}

const fieldsOf = (routine: Routine): Initial => ({
  title: routine.title,
  kind: routine.kind === 'assumed' ? 'assumed' : 'confirm',
  repeatRule: routineRule(routine),
  windowStart: routine.windowStart,
  windowEnd: routine.windowEnd,
  holdsTasks: routineHoldsTasks(routine),
});

/** Its time window, and whether the day planner may put tasks in it. */
function RoutineTimes(props: { value: FormState; onChange: (change: Partial<FormState>) => void }) {
  const { value, onChange } = props;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.timed}
            onChange={(event) => onChange({ timed: event.target.checked })}
          />
          At a time
        </label>
        {value.timed ? (
          <>
            <input
              type="time"
              aria-label="From"
              className={fieldClass}
              value={value.windowStart}
              onChange={(event) => onChange({ windowStart: event.target.value })}
            />
            <span>to</span>
            <input
              type="time"
              aria-label="To"
              className={fieldClass}
              value={value.windowEnd}
              onChange={(event) => onChange({ windowEnd: event.target.value })}
            />
            <span className="text-xs text-ink-muted">(may end the next morning)</span>
          </>
        ) : null}
      </div>
      {value.timed ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={value.holdsTasks}
            onChange={(event) => onChange({ holdsTasks: event.target.checked })}
          />
          <span>
            Tasks can go here
            <span className="block text-xs text-ink-muted">
              The day planner puts tasks in this time, as in work hours. Off, nothing is planned
              then.
            </span>
          </span>
        </label>
      ) : null}
    </>
  );
}

/** Add or edit a routine. */
export function RoutineForm(props: { routine: Routine | null; onDone: () => void }) {
  const today = useToday();
  const create = useAction('routine.create');
  const update = useAction('routine.update');
  const { routine, onDone } = props;
  return (
    <RoutineFieldsForm
      label={routine ? `Edit ${routine.title}` : 'New routine'}
      initial={routine ? fieldsOf(routine) : {}}
      saving={create.isPending || update.isPending}
      errors={[create.error, update.error]}
      onSave={(fields) => {
        if (routine) update.mutate({ id: routine.id, ...fields, today }, { onSuccess: onDone });
        else create.mutate({ ...fields, today }, { onSuccess: onDone });
      }}
      onCancel={onDone}
    />
  );
}

/** A routine's name, kind, days and times; what Save does is up to the page. */
export function RoutineFieldsForm(props: {
  label: string;
  initial: Initial;
  saveLabel?: string;
  saving?: boolean;
  errors?: unknown[];
  onSave: (fields: ScheduleFields) => void;
  onCancel: () => void;
}) {
  const today = useToday();
  const saving = props.saving ?? false;
  const [form, setForm] = useState(() => formFor(props.initial, today));
  const set = (change: Partial<FormState>) => setForm((f) => ({ ...f, ...change }));
  const rule = ruleFromDraft(form.rule);
  const badTime =
    form.timed && (!isValidLocalTime(form.windowStart) || !isValidLocalTime(form.windowEnd));
  const problem = !form.title.trim()
    ? 'Give it a name.'
    : !rule.ok
      ? rule.problem
      : badTime
        ? 'Set both times.'
        : null;

  const save = () => {
    if (problem || !rule.ok) return;
    props.onSave({
      title: form.title,
      kind: form.kind,
      repeatRule: rule.rule,
      windowStart: form.timed ? form.windowStart : null,
      windowEnd: form.timed ? form.windowEnd : null,
      holdsTasks: form.holdsTasks,
    });
  };

  return (
    <form
      className="flex flex-col gap-3 p-4"
      aria-label={props.label}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input
          className={fieldClass}
          value={form.title}
          placeholder="Water plants"
          // biome-ignore lint/a11y/noAutofocus: the form opens because the person asked for it.
          autoFocus
          onChange={(event) => set({ title: event.target.value })}
        />
      </label>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="pb-1 font-medium">Kind</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="routine-kind"
            checked={form.kind === 'confirm'}
            onChange={() => set({ kind: 'confirm' })}
          />
          Tick it off: a chore you do, such as watering the plants
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="routine-kind"
            checked={form.kind === 'assumed'}
            onChange={() => set({ kind: 'assumed' })}
          />
          Assumed: it happens unless an entry says otherwise, such as sleep or work hours
        </label>
      </fieldset>
      <RuleEditor draft={form.rule} onChange={(draft) => set({ rule: draft })} />
      <RoutineTimes value={form} onChange={set} />
      <p role="status" className="text-sm text-ink-muted">
        {problem ?? (rule.ok ? describeRepeatRule(rule.rule) : null)}
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-sm text-on-accent disabled:opacity-50"
          disabled={problem !== null || saving}
        >
          {saving ? 'Saving…' : (props.saveLabel ?? 'Save')}
        </button>
        <QuietButton onClick={props.onCancel}>Cancel</QuietButton>
      </div>
      <ActionError errors={props.errors ?? []} />
    </form>
  );
}
