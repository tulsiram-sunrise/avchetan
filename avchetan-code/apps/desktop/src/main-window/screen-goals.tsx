import {
  GOAL_SWITCHES,
  type GoalSwitch,
  goalAbout,
  goalFields,
  goalOn,
  goalProgressText,
  goalRuleText,
  type ScreenGoalAbout,
  type ScreenGoalProgress,
} from '@avchetan/core';
import { useState } from 'react';
import { useScreenGoals, useToday } from '../queries/days';
import { useAction } from '../queries/organize';
import { GoalForm } from './screen-goal-form';
import { ActionError, QuietButton } from './ui';

/** Today's progress on the Screen time card, open or not (screen-time-goals.md §1). */
export function GoalLines({ today }: { today: string }) {
  const shown = (useScreenGoals(today).data ?? []).filter(({ goal }) => goal.onCard);
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Goals" className="mb-2 flex flex-col gap-0.5 text-sm">
      {shown.map((each) => (
        <li key={each.goal.id} className="flex gap-2">
          <span aria-hidden="true" className="w-3 text-center">
            {each.state === 'passed' ? '!' : each.state === 'reached' ? '✓' : ''}
          </span>
          <span>{each.name}</span>
          <span className={each.state === 'passed' ? 'font-medium' : 'text-ink-muted'}>
            {goalProgressText(each)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** **Set a goal** or **Change goal** under a project's apps, and what it is now. */
export function ProjectGoal(props: { projectId: string; name: string; today: string }) {
  const { name } = props;
  const about: ScreenGoalAbout = { subject: 'project', projectId: props.projectId };
  const goals = useScreenGoals(props.today);
  const [open, setOpen] = useState(false);
  const current = goalOn(goals.data ?? [], about);
  if (open) {
    return (
      <GoalForm about={{ goal: about, name }} current={current} onDone={() => setOpen(false)} />
    );
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      <QuietButton disabled={!goals.isSuccess} onClick={() => setOpen(true)}>
        {current ? `Change the goal for ${name}` : `Set a goal for ${name}`}
      </QuietButton>
      {current ? <span className="text-xs text-ink-muted">{goalRuleText(current)}</span> : null}
    </div>
  );
}

/** Where one goal shows: the card, the phone's widget and a notification. */
function GoalSwitches(props: {
  progress: ScreenGoalProgress;
  disabled: boolean;
  onChange: (change: Partial<Record<GoalSwitch, boolean>>) => void;
}) {
  const { goal, name } = props.progress;
  return GOAL_SWITCHES.map(({ field, label, about }) => (
    <label key={field} className="flex items-center gap-1">
      <input
        type="checkbox"
        aria-label={about(name)}
        checked={goal[field]}
        disabled={props.disabled}
        onChange={(event) => props.onChange({ [field]: event.target.checked })}
      />
      {label}
    </label>
  ));
}

/** Settings → Screen time → **Goals**: every goal, on every device. */
export function GoalsSetting() {
  const goals = useScreenGoals(useToday());
  const save = useAction('screen.saveGoal');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const close = () => setEditing(null);
  const rows = goals.data ?? [];
  return (
    <div className="flex flex-col gap-2 text-sm">
      <h3 className="font-medium">Goals</h3>
      <p className="text-ink-muted">
        For each day, on all your devices: an app, a project or your total, at most or at least.
        Avchetan shows how far you are and never blocks anything. Notify me tells you once a day, on
        each device you use, when you pass or reach one.
      </p>
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {rows.map((each) =>
            editing === each.goal.id ? (
              <li key={each.goal.id}>
                <GoalForm
                  about={{ goal: goalAbout(each), name: each.name }}
                  current={each}
                  onDone={close}
                />
              </li>
            ) : (
              <li key={each.goal.id}>
                <div className="flex items-center gap-3">
                  <span className="flex-1">
                    {each.name} <span className="text-ink-muted">{goalRuleText(each)}</span>
                  </span>
                  <QuietButton
                    label={`Change the goal for ${each.name}`}
                    onClick={() => setEditing(each.goal.id)}
                  >
                    Change
                  </QuietButton>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <GoalSwitches
                    progress={each}
                    disabled={save.isPending}
                    onChange={(change) => save.mutate({ goal: { ...goalFields(each), ...change } })}
                  />
                </div>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {editing === 'new' ? (
        <GoalForm onDone={close} />
      ) : (
        <div>
          <QuietButton onClick={() => setEditing('new')}>Add a goal…</QuietButton>
        </div>
      )}
      <ActionError errors={[goals.error, save.error]} />
    </div>
  );
}
