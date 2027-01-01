import {
  GOAL_DEVICE_LABELS,
  GOAL_DIRECTION_LABELS,
  goalMinutes,
  type ScreenGoalAbout,
  type ScreenGoalProgress,
} from '@avchetan/core';
import { SCREEN_GOAL_DEVICES, SCREEN_GOAL_DIRECTIONS } from '@avchetan/db';
import { useId, useState } from 'react';
import { useGoalApps, useToday } from '../queries/days';
import { useAction, useProjects } from '../queries/organize';
import { AskFirst, MainButton } from './buttons';
import { ActionError, fieldClass, QuietButton } from './ui';

const NEW_GOAL_MIN = 60;

/**
 * **Set a goal** and **Change goal** (docs/product/screen-time-goals.md §1). `about` is fixed on
 * the card and when changing a goal; in Settings a new goal first asks for it.
 */
export function GoalForm(props: {
  about?: { goal: ScreenGoalAbout; name: string };
  current?: ScreenGoalProgress | undefined;
  onDone: () => void;
}) {
  const { current } = props;
  const save = useAction('screen.saveGoal');
  const remove = useAction('screen.removeGoal');
  const directionName = useId();
  const [picked, setPicked] = useState<ScreenGoalAbout | null>(null);
  const [direction, setDirection] = useState(current?.direction ?? 'at_most');
  const start = current?.goal.minutes ?? NEW_GOAL_MIN;
  const [hours, setHours] = useState(String(Math.floor(start / 60)));
  const [minutes, setMinutes] = useState(String(start % 60));
  const about = props.about?.goal ?? picked;
  const total = goalMinutes(hours, minutes);
  const pending = save.isPending || remove.isPending;
  const done = { onSuccess: props.onDone };

  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-1 font-medium">
        {props.about ? `Goal for ${props.about.name}` : 'New goal'}
      </legend>
      {props.about ? null : <GoalAboutPicker about={picked} onPick={setPicked} />}
      <div className="flex flex-wrap items-center gap-3">
        {SCREEN_GOAL_DIRECTIONS.map((each) => (
          <label key={each} className="flex items-center gap-1">
            <input
              type="radio"
              name={directionName}
              checked={direction === each}
              onChange={() => setDirection(each)}
            />
            {GOAL_DIRECTION_LABELS[each]}
          </label>
        ))}
        <NumberInput
          unit="hours"
          value={hours}
          max={24}
          invalid={total === null}
          onChange={setHours}
        />
        <NumberInput
          unit="minutes"
          value={minutes}
          max={1440}
          invalid={total === null}
          onChange={setMinutes}
        />
        a day
      </div>
      {total === null ? (
        <p className="text-danger">Whole numbers, from 1 minute to 24 hours a day.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <MainButton
          disabled={pending || about === null || total === null}
          onClick={() => {
            if (about === null || total === null) return;
            save.mutate(
              {
                goal: { ...about, direction, minutes: total },
                ...(current ? { replaces: current.goal.id } : {}),
              },
              done,
            );
          }}
        >
          {save.isPending ? 'Saving…' : 'Save goal'}
        </MainButton>
        <QuietButton focusOnShow disabled={pending} onClick={props.onDone}>
          Cancel
        </QuietButton>
        {current ? (
          <AskFirst
            button="Remove goal"
            question="Remove this goal on all your devices? The screen time itself stays."
            action="Remove goal"
            disabled={pending}
            onConfirm={() => remove.mutate({ id: current.goal.id }, done)}
          />
        ) : null}
      </div>
      <ActionError errors={[save.error, remove.error]} />
    </fieldset>
  );
}

function NumberInput(props: {
  unit: string;
  value: string;
  max: number;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-1">
      <input
        type="number"
        className={`${fieldClass} w-20`}
        min={0}
        max={props.max}
        step={1}
        value={props.value}
        aria-invalid={props.invalid}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.unit}
    </label>
  );
}

/** What the goal is about: an app, a project or a total. */
function GoalAboutPicker(props: {
  about: ScreenGoalAbout | null;
  onPick: (about: ScreenGoalAbout | null) => void;
}) {
  const { about, onPick } = props;
  const [subject, setSubject] = useState<ScreenGoalAbout['subject']>('app');
  const today = useToday();
  const apps = useGoalApps(today, subject === 'app');
  const projects = useProjects();
  const choose = (next: ScreenGoalAbout['subject']) => {
    setSubject(next);
    onPick(next === 'total' ? { subject: 'total', devices: 'all' } : null);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="What the goal is about"
          className={fieldClass}
          value={subject}
          onChange={(event) => choose(event.target.value as ScreenGoalAbout['subject'])}
        >
          <option value="app">An app</option>
          <option value="project">A project</option>
          <option value="total">Total screen time</option>
        </select>
        {subject === 'app' ? (
          <select
            aria-label="App"
            className={fieldClass}
            value={about?.subject === 'app' ? about.app : ''}
            onChange={(event) => {
              const app = apps.data?.find((row) => row.app === event.target.value);
              onPick(app ? { subject: 'app', app: app.app, appName: app.appName } : null);
            }}
          >
            <option value="">Choose an app</option>
            {(apps.data ?? []).map((row) => (
              <option key={row.app} value={row.app}>
                {row.label}
              </option>
            ))}
          </select>
        ) : null}
        {subject === 'project' ? (
          <select
            aria-label="Project"
            className={fieldClass}
            value={about?.subject === 'project' ? about.projectId : ''}
            onChange={(event) =>
              onPick(
                event.target.value ? { subject: 'project', projectId: event.target.value } : null,
              )
            }
          >
            <option value="">Choose a project</option>
            {(projects.data ?? []).map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        ) : null}
        {subject === 'total' ? (
          <select
            aria-label="Which screens"
            className={fieldClass}
            value={about?.subject === 'total' ? about.devices : 'all'}
            onChange={(event) => {
              const devices = SCREEN_GOAL_DEVICES.find((each) => each === event.target.value);
              if (devices) onPick({ subject: 'total', devices });
            }}
          >
            {SCREEN_GOAL_DEVICES.map((devices) => (
              <option key={devices} value={devices}>
                {GOAL_DEVICE_LABELS[devices]}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {subject === 'app' ? (
        <p className="text-ink-muted">
          Apps you used in the last 30 days. A PC app's goal also counts the phone's app of the same
          name. A website in a browser can't have a goal.
        </p>
      ) : null}
      {subject === 'project' && projects.data?.length === 0 ? (
        <p className="text-ink-muted">
          No projects yet. Make one on the Projects page, then come back.
        </p>
      ) : null}
      <ActionError errors={[apps.error, projects.error]} />
    </div>
  );
}
