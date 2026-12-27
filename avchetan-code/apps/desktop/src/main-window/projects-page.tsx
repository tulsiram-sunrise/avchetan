import type { Project } from '@avchetan/db/sqlite';
import { useState } from 'react';
import { useAction, useArchivedProjects, useProjects } from '../queries/organize';
import { CollectionPage } from './collection-page';
import { RecognitionWordsField } from './recognition-words-field';
import { ActionError, EditableText, fieldClass, panelClass, QuietButton } from './ui';
import { useUndo } from './undo-bar';

function ProjectLine(props: { project: Project; onOpen: () => void }) {
  const { project } = props;
  const archive = useAction('project.archive');
  const undo = useUndo();
  return (
    <li className="flex flex-col gap-1 px-4 py-2.5 text-sm">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="text-left hover:text-accent hover:underline"
            onClick={props.onOpen}
          >
            {project.name}
          </button>
          {project.description ? (
            <p className="text-xs text-ink-muted">{project.description}</p>
          ) : null}
        </div>
        <QuietButton
          label={`Archive ${project.name}`}
          onClick={() =>
            undo.later({
              key: project.id,
              message: `Archived ${project.name}`,
              commit: async () => void (await archive.mutateAsync({ id: project.id })),
            })
          }
        >
          Archive
        </QuietButton>
      </div>
    </li>
  );
}

/** What was archived, closed to begin with, each with **Restore**. */
function ArchivedProjects() {
  const archived = useArchivedProjects();
  const restore = useAction('project.restore');
  const rows = archived.data ?? [];
  if (rows.length === 0) return <ActionError errors={[archived.error]} />;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-muted">Archived ({rows.length})</summary>
      <p className="my-2 text-ink-muted">
        The AI doesn't link new entries to these. They keep what they have, and their words and
        rules for screen time still count.
      </p>
      <ul className={panelClass}>
        {rows.map((project) => (
          <li key={project.id} className="flex items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1">{project.name}</span>
            <QuietButton
              label={`Restore ${project.name}`}
              disabled={restore.isPending}
              onClick={() => restore.mutate({ id: project.id })}
            >
              Restore
            </QuietButton>
          </li>
        ))}
      </ul>
      <ActionError errors={[restore.error]} />
    </details>
  );
}

/** The Projects page: active projects, and one project's page when opened. */
export function ProjectsPage(props: {
  requestedProject?: string | null;
  onOpenTag: (path: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const projects = useProjects();
  const create = useAction('project.create');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [openId, setOpenId] = useState<string | null>(props.requestedProject ?? null);
  const undo = useUndo();
  const all = projects.data ?? [];
  const shown = all.filter((project) => !undo.isHidden(project.id));

  if (openId) {
    return (
      <ProjectPage
        id={openId}
        project={all.find((project) => project.id === openId)}
        loaded={projects.isSuccess}
        onBack={() => setOpenId(null)}
        onOpenTag={props.onOpenTag}
        onOpenDay={props.onOpenDay}
      />
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-ink-muted">
        Entries are linked to a project only if it's listed here. The description helps the AI
        recognize it. Click a project to see its entries, totals and tasks, and to rename it.
      </p>
      {shown.length > 0 ? (
        <ul className={panelClass}>
          {shown.map((project) => (
            <ProjectLine key={project.id} project={project} onOpen={() => setOpenId(project.id)} />
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(
            { name: name.trim(), description: description.trim() || null },
            {
              onSuccess: () => {
                setName('');
                setDescription('');
              },
            },
          );
        }}
      >
        <input
          aria-label="New project name"
          className={fieldClass}
          placeholder="New project"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <input
          aria-label="Project description"
          className={`${fieldClass} min-w-64 flex-1`}
          placeholder="What it's about (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-sm text-on-accent disabled:opacity-50"
          disabled={!name.trim() || create.isPending}
        >
          Add
        </button>
      </form>
      <ActionError errors={[create.error]} />
      <ArchivedProjects />
    </div>
  );
}

function ProjectPage(props: {
  id: string;
  project: Project | undefined;
  loaded: boolean;
  onBack: () => void;
  onOpenTag: (path: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const rename = useAction('project.rename');
  const { project } = props;
  if (props.loaded && !project) {
    // Archived or deleted on another device.
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="text-ink-muted">This project isn't active any more.</p>
        <QuietButton onClick={props.onBack}>Back to Projects</QuietButton>
      </div>
    );
  }
  if (!project) return null;
  return (
    <div className="flex flex-col gap-1">
      <CollectionPage
        of={{ projectId: project.id }}
        title={
          <EditableText
            value={project.name}
            label="project name"
            onSave={(name) => rename.mutate({ id: project.id, name })}
          />
        }
        color={project.color}
        back={{ label: 'Projects', onBack: props.onBack }}
        empty={`Nothing is linked to ${project.name} yet. Mention it in an entry ("worked on ${project.name} for an hour") and the AI links the entry here.`}
        onOpenTag={props.onOpenTag}
        onOpenDay={props.onOpenDay}
        settings={<RecognitionWordsField projectId={project.id} projectName={project.name} />}
      />
      <ActionError errors={[rename.error]} />
    </div>
  );
}
