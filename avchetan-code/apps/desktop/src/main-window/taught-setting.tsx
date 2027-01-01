import type { TaughtItem, TeachDraft } from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import { useState } from 'react';
import { GUIDE_URL, openExternal } from '../help';
import { useAction, useTaught } from '../queries/organize';
import { DangerButton } from './buttons';
import { CommandForm } from './taught-command-form';
import { ShortcutForm } from './taught-shortcut-form';
import { pageName } from './taught-step-fields';
import { TeachBox } from './teach-box';
import { ActionError, panelClass, QuietButton } from './ui';
import { useUndo } from './undo-bar';

const log = createLogger('settings');

/** How a taught name is typed: `/leaving` for a command, `gym` for a shortcut. */
const typedName = ({ recipe }: TaughtItem) =>
  recipe.kind === 'command' ? `/${recipe.name}` : recipe.name;

/** The new recipe's form: empty, or as the AI understood it. */
type Adding = { kind: 'command' | 'shortcut'; made?: TeachDraft | undefined };

/** Settings → Capture box → **Taught**: your own commands and shortcuts (teach-avchetan.md §4). */
export function TaughtSetting() {
  const taught = useTaught(pageName);
  const undo = useUndo();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const rows = (taught.data ?? []).filter(({ recipe }) => !undo.isHidden(recipe.id));
  const add = (kind: Adding['kind'], made?: TeachDraft) => {
    setEditing(null);
    setAdding({ kind, made });
  };
  const close = () => setAdding(null);
  const closeAll = () => {
    setEditing(null);
    setAdding(null);
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Taught</h2>
      <p className="text-sm text-ink-muted">
        Your own commands and shortcuts, on all your devices. A{' '}
        <span className="text-ink">command</span> does several things at once: <code>/leaving</code>{' '}
        could log that you left and add a task for tomorrow. A{' '}
        <span className="text-ink">shortcut</span> is one word that logs an activity:{' '}
        <code>gym</code>, or <code>gym 45</code>. Neither needs the AI to run.{' '}
        <button
          type="button"
          className="underline"
          onClick={() =>
            void openExternal(`${GUIDE_URL}/teach-avchetan`).catch(() =>
              log.warn('could not open a link'),
            )
          }
        >
          How it works
        </button>
      </p>
      {rows.length > 0 ? (
        <ul className={panelClass}>
          {rows.map((item) => (
            <li key={item.recipe.id} className="px-3 py-2">
              {editing === item.recipe.id ? (
                <EditForm item={item} onDone={() => setEditing(null)} />
              ) : (
                <TaughtRow
                  item={item}
                  onEdit={() => {
                    setAdding(null);
                    setEditing(item.recipe.id);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <TeachBox
        onAsk={closeAll}
        formOpen={adding !== null || editing !== null}
        onDraft={(made) => add(made.kind, made)}
      />
      {adding ? <NewForm adding={adding} onDone={close} /> : null}
      {adding ? null : (
        <div className="flex flex-wrap gap-2">
          <QuietButton onClick={() => add('command')}>Make a command…</QuietButton>
          <QuietButton onClick={() => add('shortcut')}>Make a shortcut…</QuietButton>
        </div>
      )}
      <ActionError errors={[taught.error]} />
    </section>
  );
}

function NewForm({ adding, onDone }: { adding: Adding; onDone: () => void }) {
  const { kind, made } = adding;
  return kind === 'command' ? (
    <CommandForm made={made?.kind === 'command' ? made : undefined} onDone={onDone} />
  ) : (
    <ShortcutForm made={made?.kind === 'shortcut' ? made : undefined} onDone={onDone} />
  );
}

function EditForm({ item, onDone }: { item: TaughtItem; onDone: () => void }) {
  const { recipe, read } = item;
  if (read?.kind === 'command') {
    return <CommandForm current={{ ...recipe, body: read.body }} onDone={onDone} />;
  }
  if (read?.kind === 'shortcut') {
    return <ShortcutForm current={{ ...recipe, body: read.body }} onDone={onDone} />;
  }
  return null;
}

function TaughtRow({ item, onEdit }: { item: TaughtItem; onEdit: () => void }) {
  const { recipe, read, summary, problem } = item;
  const name = typedName(item);
  const setEnabled = useAction('recipe.setEnabled');
  const remove = useAction('recipe.remove');
  const undo = useUndo();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="checkbox"
            aria-label={`Use ${name}`}
            checked={recipe.enabled}
            disabled={setEnabled.isPending}
            onChange={(event) =>
              setEnabled.mutate({ id: recipe.id, enabled: event.target.checked })
            }
          />
          <span className="min-w-0 break-words">
            <span className="font-medium">{name}</span>{' '}
            <span className="text-ink-muted">{summary}</span>
          </span>
        </label>
        {read ? (
          <QuietButton label={`Edit ${name}`} onClick={onEdit}>
            Edit
          </QuietButton>
        ) : null}
        <DangerButton
          label={`Delete ${name}`}
          onClick={() =>
            undo.later({
              key: recipe.id,
              message: `Deleted ${name}`,
              commit: async () => void (await remove.mutateAsync({ id: recipe.id })),
            })
          }
        >
          Delete
        </DangerButton>
      </div>
      {problem ? <p className="text-xs text-danger">{problem}</p> : null}
      <ActionError errors={[setEnabled.error, remove.error]} />
    </div>
  );
}
