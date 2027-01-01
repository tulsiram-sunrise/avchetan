import { createLogger } from '@avchetan/shared';
import { useState } from 'react';
import { z } from 'zod';
import { useAction, useProjects } from '../queries/organize';
import { ActionError, fieldClass, QuietButton } from './ui';

const log = createLogger('settings');

const createdProjectSchema = z.object({ id: z.string().min(1) });

const NEW_PROJECT = '__new__';

/** The rule's project, with New project… so a rule doesn't wait for the Projects page (audit bug 9). */
export function ProjectPicker(props: { value: string; onChange: (id: string) => void }) {
  const projects = useProjects().data ?? [];
  const create = useAction('project.create');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const { onChange } = props;

  const add = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    create.mutate(
      { name: trimmed, description: null },
      {
        // The dock answers with the project it made (or the one that had that name already).
        onSuccess: (made) => {
          const project = createdProjectSchema.safeParse(made);
          if (project.success) onChange(project.data.id);
          else log.warn('the new project came back without its ID');
          setAdding(false);
          setName('');
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1">
        Project
        <select
          className={fieldClass}
          value={adding ? NEW_PROJECT : props.value}
          onChange={(e) => {
            if (e.target.value === NEW_PROJECT) setAdding(true);
            else {
              setAdding(false);
              props.onChange(e.target.value);
            }
          }}
        >
          <option value="">None</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
          <option value={NEW_PROJECT}>New project…</option>
        </select>
      </label>
      {adding ? (
        <div className="flex items-center gap-2">
          <input
            className={`${fieldClass} flex-1`}
            aria-label="New project name"
            placeholder="Name, like Engineering"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <QuietButton disabled={!name.trim() || create.isPending} onClick={add}>
            Add project
          </QuietButton>
        </div>
      ) : null}
      <ActionError errors={[create.error]} />
    </div>
  );
}
