import { exerciseLines, metricsText, windowContextOf } from '@avchetan/core';
import type { Activity, RawLog, Task } from '@avchetan/db/sqlite';
import { formatDueDate } from '@avchetan/shared';
import { useState } from 'react';
import { useAction, useActiveCategories, useCategoryNames } from '../queries/organize';
import { useServices } from '../services-context';
import { DangerButton } from './buttons';
import { MetricsEditor } from './metrics-editor';
import { TaskCheckbox, TaskStatus, taskTitleClass, useTaskMenu } from './task-actions';
import { TaskPromises } from './task-promises';
import { ActionError, EditableText, fieldClass, QuietButton } from './ui';
import { useUndo } from './undo-bar';
import { RuleForm } from './window-context-setting';

export function ActivityRow({ activity }: { activity: Activity }) {
  const names = useCategoryNames();
  const categories = useActiveCategories();
  const edit = useAction('activity.edit');
  const { actions } = useServices();
  const undo = useUndo();
  const metrics = metricsText(activity.metrics);
  const [editingNumbers, setEditingNumbers] = useState(false);
  const isActive = categories.data?.some((category) => category.id === activity.categoryId);

  if (undo.isHidden(activity.id)) return null;
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Category of ${activity.title}`}
          className={`${fieldClass} text-xs`}
          value={activity.categoryId}
          onChange={(event) => edit.mutate({ id: activity.id, categoryId: event.target.value })}
        >
          {isActive ? null : (
            <option value={activity.categoryId}>
              {names.data?.get(activity.categoryId) ?? '…'}
            </option>
          )}
          {categories.data?.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <EditableText
          value={activity.title}
          label="activity title"
          onSave={(title) => edit.mutate({ id: activity.id, title })}
        />
        {activity.isUserEdited ? <span className="text-xs text-ink-muted">edited</span> : null}
        <QuietButton
          label={`Edit the numbers of ${activity.title}`}
          onClick={() => setEditingNumbers((open) => !open)}
        >
          {metrics ? 'Edit numbers' : 'Add numbers'}
        </QuietButton>
        <DangerButton
          label={`Delete ${activity.title}`}
          onClick={() =>
            undo.later({
              key: activity.id,
              message: 'Activity deleted.',
              commit: async () => {
                await actions.run('activity.delete', { id: activity.id });
              },
            })
          }
        >
          Delete
        </DangerButton>
      </div>
      {editingNumbers ? (
        <MetricsEditor activity={activity} onClose={() => setEditingNumbers(false)} />
      ) : metrics ? (
        <p className="text-xs text-ink-muted">{metrics}</p>
      ) : null}
      {exerciseLines(activity.metrics).map((line) => (
        <p key={line} className="text-xs text-ink-muted">
          {line}
        </p>
      ))}
      <ActionError errors={[edit.error]} />
    </li>
  );
}

export function TaskRow({ task }: { task: Task }) {
  const menu = useTaskMenu(task);
  if (menu.hidden) return null;
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <TaskCheckbox task={task} />
        <span className={taskTitleClass(task)}>{task.title}</span>
        {task.dueDate ? (
          <span className="text-xs text-ink-muted">due {formatDueDate(task.dueDate)}</span>
        ) : null}
        <TaskStatus task={task} />
        <TaskPromises task={task} />
        <span className="flex-1" />
        {menu.button}
      </div>
      {menu.panel}
    </li>
  );
}

/** `kept`: the line saying what Organize again leaves alone (`keptOnReorganize`). */
export function EntryActions({ rawLog, kept }: { rawLog: RawLog; kept?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(rawLog.content);
  const requeue = useAction('log.requeue');
  const editContent = useAction('log.editContent');
  const { actions } = useServices();
  const undo = useUndo();
  const setPrivacy = useAction('log.setPrivacy');
  const [confirmPrivate, setConfirmPrivate] = useState(false);
  const busy = requeue.isPending || editContent.isPending || setPrivacy.isPending;
  const isPrivate = rawLog.privacy !== 'normal';
  const window = windowContextOf(rawLog.context);
  const [makingRule, setMakingRule] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            editContent.mutate({ id: rawLog.id, content: text });
          }}
        >
          <textarea
            aria-label="Entry text"
            className={`${fieldClass} min-h-16`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-accent px-2 py-1 text-xs text-on-accent disabled:opacity-50"
              disabled={busy || !text.trim() || text === rawLog.content}
            >
              Save and organize again
            </button>
            <QuietButton onClick={() => setEditing(false)}>Cancel</QuietButton>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <QuietButton disabled={busy} onClick={() => requeue.mutate({ id: rawLog.id })}>
            {rawLog.status === 'processed' ? 'Organize again' : 'Organize now'}
          </QuietButton>
          <QuietButton disabled={busy} onClick={() => setEditing(true)}>
            Edit text
          </QuietButton>
          {isPrivate ? (
            <QuietButton
              disabled={busy}
              onClick={() => setPrivacy.mutate({ id: rawLog.id, privacy: 'normal' })}
            >
              Make normal
            </QuietButton>
          ) : (
            <QuietButton disabled={busy || confirmPrivate} onClick={() => setConfirmPrivate(true)}>
              Make private
            </QuietButton>
          )}
          {window && !makingRule ? (
            <QuietButton onClick={() => setMakingRule(true)}>Make a rule from this</QuietButton>
          ) : null}
          <DangerButton
            disabled={busy}
            onClick={() =>
              undo.later({
                key: rawLog.id,
                message: 'Entry deleted.',
                commit: async () => {
                  await actions.run('log.delete', { id: rawLog.id });
                },
              })
            }
          >
            Delete entry
          </DangerButton>
        </div>
      )}
      {kept && !editing ? <p>{kept}</p> : null}
      {confirmPrivate && !isPrivate ? (
        <div className="flex flex-col gap-1">
          <p>
            From now on only a local AI reads this entry. Anything a cloud AI already made from it
            stays.
          </p>
          <div className="flex gap-2">
            <QuietButton
              disabled={busy}
              onClick={() =>
                setPrivacy.mutate(
                  { id: rawLog.id, privacy: 'local_only' },
                  { onSettled: () => setConfirmPrivate(false) },
                )
              }
            >
              Make it private
            </QuietButton>
            <QuietButton onClick={() => setConfirmPrivate(false)}>Cancel</QuietButton>
          </div>
        </div>
      ) : null}
      {window ? (
        <p className="break-words">
          Typed over {window.app_name} ({window.app})
          {window.window_title ? `: ${window.window_title}` : ''}
        </p>
      ) : null}
      {window && makingRule ? (
        <RuleForm sample={window} onDone={() => setMakingRule(false)} />
      ) : null}
      <ActionError errors={[requeue.error, editContent.error, setPrivacy.error]} />
    </div>
  );
}
