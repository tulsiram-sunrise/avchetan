import {
  checkShortcut,
  metricChoice,
  metricChoicesFor,
  type ShortcutDraft,
  type ShortcutProblems,
  shortcutDraft,
  withRows,
} from '@avchetan/core';
import type { ShortcutBody } from '@avchetan/shared';
import { useState } from 'react';
import { useAction, useActiveCategories, useProjects } from '../queries/organize';
import { MetricRowsFields } from './metric-rows';
import { fieldLabelClass, Problem, TaughtForm } from './taught-form';
import { fieldClass } from './ui';

/** Making or changing a capture shortcut by hand (docs/product/teach-avchetan.md §2). */
export function ShortcutForm(props: {
  current?: { id: string; name: string; body: ShortcutBody };
  onDone: () => void;
}) {
  const { current } = props;
  const save = useAction('recipe.save');
  const [draft, setDraft] = useState(() => shortcutDraft(current?.name, current?.body));
  const [problems, setProblems] = useState<ShortcutProblems | null>(null);
  const change = (patch: Partial<ShortcutDraft>) => {
    setDraft((old) => ({ ...old, ...patch }));
    setProblems(null);
  };
  const submit = () => {
    const checked = checkShortcut(draft, current?.body);
    if (!checked.ok) return setProblems(checked.problems);
    const { name, body } = checked;
    save.mutate(
      { recipe: { kind: 'shortcut', name, body }, ...(current ? { replaces: current.id } : {}) },
      { onSuccess: props.onDone },
    );
  };

  return (
    <TaughtForm
      label={current ? `Change ${current.name}` : 'New shortcut'}
      saving={save.isPending}
      error={save.error}
      onSave={submit}
      onCancel={props.onDone}
    >
      <div>
        <label className={fieldLabelClass}>
          Word you type on its own
          <input
            className={`${fieldClass} w-56`}
            value={draft.name}
            placeholder="gym"
            // biome-ignore lint/a11y/noAutofocus: the user just asked for this form
            autoFocus
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <Problem text={problems?.name} />
      </div>
      <div>
        <label className={fieldLabelClass}>
          Activity it logs
          <input
            className={`${fieldClass} w-56`}
            value={draft.title}
            placeholder="Workout"
            onChange={(event) => change({ title: event.target.value })}
          />
        </label>
        <Problem text={problems?.title} />
      </div>
      <CategoryAndProject draft={draft} problem={problems?.category} onChange={change} />
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1">Its usual numbers (optional)</legend>
        <MetricRowsFields
          choices={metricChoicesFor(current?.body.metrics ?? {})}
          rows={draft.rows}
          problems={problems?.rows ?? []}
          onChange={(rows) => change(withRows(draft, rows))}
        />
      </fieldset>
      <NumberChoice draft={draft} problem={problems?.number} onChange={change} />
      <div>
        <label className={fieldLabelClass}>
          Tags (optional, with commas between)
          <input
            className={`${fieldClass} w-56`}
            value={draft.tags}
            placeholder="fitness"
            onChange={(event) => change({ tags: event.target.value })}
          />
        </label>
      </div>
    </TaughtForm>
  );
}

/** Shown once there is a number to change: a shortcut may have none. */
function NumberChoice(props: {
  draft: ShortcutDraft;
  problem: string | null | undefined;
  onChange: (patch: Partial<ShortcutDraft>) => void;
}) {
  const { draft, onChange } = props;
  if (draft.rows.length === 0) return null;
  return (
    <div>
      <label className={fieldLabelClass}>
        A number typed after the word changes
        <select
          className={`${fieldClass} w-56`}
          value={draft.numberMetric}
          onChange={(event) => onChange({ numberMetric: event.target.value })}
        >
          <option value="">nothing (then it’s a normal entry)</option>
          {[...new Set(draft.rows.map((row) => row.key))].map((key) => (
            <option key={key} value={key}>
              {metricChoice(key).label}
            </option>
          ))}
        </select>
      </label>
      <Problem text={props.problem} />
    </div>
  );
}

function CategoryAndProject(props: {
  draft: ShortcutDraft;
  problem: string | null | undefined;
  onChange: (patch: Partial<ShortcutDraft>) => void;
}) {
  const { draft, onChange } = props;
  const categories = useActiveCategories().data ?? [];
  const projects = useProjects().data ?? [];
  return (
    <div className="flex flex-wrap gap-4">
      <div>
        <label className={fieldLabelClass}>
          Category
          <select
            className={fieldClass}
            value={draft.categoryId}
            onChange={(event) => onChange({ categoryId: event.target.value })}
          >
            <option value="">Choose a category</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <Problem text={props.problem} />
      </div>
      <div>
        <label className={fieldLabelClass}>
          Project (optional)
          <select
            className={fieldClass}
            value={draft.projectId}
            onChange={(event) => onChange({ projectId: event.target.value })}
          >
            <option value="">None</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
