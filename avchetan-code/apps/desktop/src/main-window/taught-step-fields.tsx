import { newShow, newStep, STEP_CHOICES } from '@avchetan/core';
import { RECIPE_DUE_DAYS, RECIPE_SHOW_DAYS, type RecipeStep } from '@avchetan/shared';
import { PC_PLACES } from '../services/open-places';
import { fieldClass } from './ui';

type Step<K extends RecipeStep['do']> = Extract<RecipeStep, { do: K }>;

const LISTS: Record<Step<'show'>['what'], string> = {
  tasks_done: 'tasks done',
  tasks_due: 'tasks due',
  tasks_overdue: 'overdue tasks',
  waiting_on: 'what I’m waiting on from others',
  entries: 'entries',
};

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const DAY_NAMES: Record<string, string> = {
  today: 'today',
  yesterday: 'yesterday',
  tomorrow: 'tomorrow',
  last_7_days: 'in the last 7 days',
};

function Pick<T extends string>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  return (
    <select
      aria-label={props.label}
      className={fieldClass}
      value={props.value}
      onChange={(event) => {
        const picked = props.options.find((option) => option.value === event.target.value);
        if (picked) props.onPick(picked.value);
      }}
    >
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Words(props: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      aria-label={props.label}
      className={`${fieldClass} min-w-40 flex-1`}
      value={props.value}
      placeholder={props.placeholder}
      onChange={(event) => props.onChange(event.target.value)}
    />
  );
}

/** What one step does and its values, in one line (docs/product/teach-avchetan.md §1). */
export function StepFields(props: {
  step: RecipeStep;
  /** `Step 2`, before each field's name for a screen reader. */
  label: string;
  onChange: (step: RecipeStep) => void;
}) {
  const { step, label, onChange } = props;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <Pick
        label={`${label}: what to do`}
        value={step.do}
        options={STEP_CHOICES.map((choice) => ({ value: choice.do, label: choice.label }))}
        onPick={(kind) => onChange(newStep(kind))}
      />
      <StepValues step={step} label={label} onChange={onChange} />
    </div>
  );
}

function StepValues(props: {
  step: RecipeStep;
  label: string;
  onChange: (step: RecipeStep) => void;
}) {
  const { step, label, onChange } = props;
  switch (step.do) {
    case 'log':
      return (
        <Words
          label={`${label}: entry`}
          value={step.text}
          placeholder="Left the office #work"
          onChange={(text) => onChange({ ...step, text })}
        />
      );
    case 'add_task':
      return (
        <>
          <Words
            label={`${label}: task`}
            value={step.title}
            placeholder="Pack lunch"
            onChange={(title) => onChange({ ...step, title })}
          />
          <Pick
            label={`${label}: due`}
            value={step.due ?? 'none'}
            options={[
              { value: 'none', label: 'no due date' },
              ...RECIPE_DUE_DAYS.map((day) => ({
                value: day,
                label: `due ${DAY_NAMES[day] ?? `next ${capitalized(day)}`}`,
              })),
            ]}
            onPick={(due) => onChange({ ...step, due: due === 'none' ? null : due })}
          />
        </>
      );
    case 'done':
      return (
        <Words
          label={`${label}: words from the task`}
          value={step.words}
          placeholder="Words from the task"
          onChange={(words) => onChange({ ...step, words })}
        />
      );
    case 'find':
      return (
        <Words
          label={`${label}: words to search for`}
          value={step.words}
          placeholder="Words to search for"
          onChange={(words) => onChange({ ...step, words })}
        />
      );
    case 'open':
      return (
        <Pick
          label={`${label}: page`}
          value={step.page}
          options={pageOptions(step.page)}
          onPick={(page) => onChange({ ...step, page })}
        />
      );
    case 'show':
      return <ShowValues step={step} label={label} onChange={onChange} />;
    case 'brief':
    case 'sync':
    case 'lock':
      return null;
  }
}

/** A page's name on this PC; a page typed or taught another way keeps its own words. */
export function pageName(page: string): string {
  return PC_PLACES.find(({ id }) => id === page)?.name ?? page;
}

function pageOptions(current: string) {
  const pages = PC_PLACES.map(({ id, name }) => ({ value: id, label: name }));
  const known = pages.some(({ value }) => value === current);
  return known ? pages : [{ value: current, label: current }, ...pages];
}

function ShowValues(props: {
  step: Step<'show'>;
  label: string;
  onChange: (step: RecipeStep) => void;
}) {
  const { step, label, onChange } = props;
  return (
    <>
      <Pick
        label={`${label}: list`}
        value={step.what}
        options={(Object.keys(LISTS) as Step<'show'>['what'][]).map((what) => ({
          value: what,
          label: LISTS[what],
        }))}
        onPick={(what) => onChange(newShow(what, step))}
      />
      {'when' in step ? (
        <Pick
          label={`${label}: day`}
          value={step.when}
          options={RECIPE_SHOW_DAYS.map((day) => ({
            value: day,
            label: DAY_NAMES[day] ?? `last ${capitalized(day)}`,
          }))}
          onPick={(when) => onChange({ ...step, when })}
        />
      ) : null}
      {step.what === 'entries' ? (
        <>
          <Words
            label={`${label}: with these words`}
            value={step.words ?? ''}
            placeholder="With these words (optional)"
            onChange={(words) => onChange({ ...step, words })}
          />
          <Words
            label={`${label}: with this tag`}
            value={step.tag ?? ''}
            placeholder="With this tag (optional)"
            onChange={(tag) => onChange({ ...step, tag })}
          />
        </>
      ) : null}
    </>
  );
}
