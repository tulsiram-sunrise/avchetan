import type { UseQueryResult } from '@tanstack/react-query';
import { useAction } from '../queries/organize';
import { ActionError, panelClass, QuietButton } from './ui';
import { useUndo } from './undo-bar';

type Archivable = { id: string; name: string };

/** **Archive** on a project's or category's line: written after the time to undo is up. */
export function ArchiveButton(props: {
  item: Archivable;
  action: 'project.archive' | 'category.archive';
}) {
  const { id, name } = props.item;
  const archive = useAction(props.action);
  const undo = useUndo();
  return (
    <QuietButton
      label={`Archive ${name}`}
      onClick={() =>
        undo.later({
          key: id,
          message: `Archived ${name}`,
          commit: async () => void (await archive.mutateAsync({ id })),
        })
      }
    >
      Archive
    </QuietButton>
  );
}

/** What was archived, closed to begin with, each with **Restore**. */
export function ArchivedList(props: {
  archived: UseQueryResult<readonly Archivable[]>;
  action: 'project.restore' | 'category.restore';
  /** What being archived means for these. */
  about: string;
}) {
  const { archived } = props;
  const restore = useAction(props.action);
  const rows = archived.data ?? [];
  if (rows.length === 0) return <ActionError errors={[archived.error, restore.error]} />;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-muted">Archived ({rows.length})</summary>
      <p className="my-2 text-ink-muted">{props.about}</p>
      <ul className={panelClass}>
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1">{row.name}</span>
            <QuietButton
              label={`Restore ${row.name}`}
              disabled={restore.isPending}
              onClick={() => restore.mutate({ id: row.id })}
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
