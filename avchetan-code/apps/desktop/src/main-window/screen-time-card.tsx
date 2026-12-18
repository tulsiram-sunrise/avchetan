import {
  type DayScreenTime,
  displayAppName,
  focusTimesText,
  localHourOf,
  type ScreenAppTime,
  type ScreenFocusBlock,
  type ScreenProjectTime,
  screenDurationText,
} from '@avchetan/core';
import { useId, useState } from 'react';
import { useDayScreenTime, useUnassignedScreenTime } from '../queries/days';
import { useAction, useProjects } from '../queries/organize';
import { useServices } from '../services-context';
import { useScreenTimeSettings } from './screen-time-setting';
import { ActionError, fieldClass, panelClass, QuietButton } from './ui';

const dangerClass = 'rounded-lg bg-danger px-3 py-1 text-xs text-white disabled:opacity-50';

/**
 * The day's screen time from every device, collapsed under the day's cards
 * (docs/product/screen-time.md#4-the-screen-time-card). No card on a day without screen time;
 * on today, with screen time off, a line to turn it on.
 */
export function ScreenTimeCard({ day, today }: { day: string; today: string }) {
  const screen = useDayScreenTime(day);
  const { settings, change } = useScreenTimeSettings();
  const [open, setOpen] = useState(false);
  const data = screen.data;
  if (!data) return null;

  if (data.totalSec === 0 && data.focusBlocks.length === 0) {
    const current = settings.data;
    // The offer on Days asks first; after it, a quiet line on today only.
    if (day !== today || !current || current.enabled || !current.offered) return null;
    return (
      <section aria-label="Screen time" className="flex items-center gap-3 text-sm">
        <span className="text-ink-muted">Screen time is off.</span>
        <QuietButton disabled={change.isPending} onClick={() => change.mutate({ enabled: true })}>
          Turn on
        </QuietButton>
        <ActionError errors={[change.error]} />
      </section>
    );
  }

  return (
    <section aria-label="Screen time">
      <button
        type="button"
        className="mb-2 flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wide text-ink-muted"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>Screen time · {screenDurationText(data.totalSec)}</span>
        <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
      </button>
      {open ? <ScreenTimeDetails day={day} today={today} data={data} /> : null}
    </section>
  );
}

function ScreenTimeDetails(props: { day: string; today: string; data: DayScreenTime }) {
  const { data, day } = props;
  const projects = useProjects();
  const projectName = (id: string | null) =>
    id === null
      ? 'No project'
      : (projects.data?.find((project) => project.id === id)?.name ?? 'Archived project');
  const largest = Math.max(1, ...data.projects.map((project) => project.activeSec));

  return (
    <div className={`${panelClass} [&>*]:px-4 [&>*]:py-2`}>
      <ul className="flex flex-col gap-1">
        {data.projects.map((project) => (
          <ProjectRow
            key={project.projectId ?? 'none'}
            project={project}
            name={projectName(project.projectId)}
            share={project.activeSec / largest}
            today={props.today}
          />
        ))}
      </ul>
      {data.focusBlocks.length > 0 ? (
        <ul aria-label="Focus blocks" className="flex flex-col gap-1">
          {data.focusBlocks.map((block) => (
            <FocusRow key={block.id} block={block} subject={focusSubject(block, projectName)} />
          ))}
        </ul>
      ) : null}
      {data.lateSec >= 60 ? (
        <p className="text-sm text-ink-muted">
          Late: {screenDurationText(data.lateSec)} after 23:00
        </p>
      ) : null}
      <DeleteDay day={day} />
    </div>
  );
}

function focusSubject(block: ScreenFocusBlock, projectName: (id: string | null) => string) {
  if (block.projectId) return projectName(block.projectId);
  return block.app ? displayAppName(block.app, block.app) : 'Focused work';
}

function ProjectRow(props: {
  project: ScreenProjectTime;
  name: string;
  share: number;
  today: string;
}) {
  const { project, name } = props;
  const [open, setOpen] = useState(false);
  const shownApps = project.apps
    .slice(0, 2)
    .map((app) => displayAppName(app.app, app.appName))
    .join(', ');
  return (
    <li className="flex flex-col gap-1">
      <button
        type="button"
        className="flex items-center gap-3 text-left text-sm"
        aria-expanded={open}
        aria-label={`${name}, ${screenDurationText(project.activeSec)}. Show its apps`}
        onClick={() => setOpen(!open)}
      >
        <span className="w-32 truncate">{name}</span>
        <span aria-hidden="true" className="h-2 flex-1 rounded bg-surface">
          <span
            className="block h-2 rounded bg-accent"
            style={{ width: `${Math.round(props.share * 100)}%` }}
          />
        </span>
        <span className="w-24 text-right">{screenDurationText(project.activeSec)}</span>
        {project.projectId === null ? (
          <span className="w-32 truncate text-ink-muted">
            ({shownApps}
            {project.apps.length > 2 ? '…' : ''})
          </span>
        ) : null}
      </button>
      {open ? (
        <ul aria-label={`Apps in ${name}`} className="ml-4 flex flex-col gap-1">
          {project.apps.map((app) => (
            <AppRow
              key={app.app.toLowerCase()}
              app={app}
              unassigned={project.projectId === null}
              today={props.today}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

type AppStep = 'idle' | 'ignoring' | 'assigning';

function AppRow(props: { app: ScreenAppTime; unassigned: boolean; today: string }) {
  const { app } = props;
  const name = displayAppName(app.app, app.appName);
  const [step, setStep] = useState<AppStep>('idle');
  const ignore = useAction('screen.ignoreApp');
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate">{name}</span>
        <span className="text-ink-muted">{screenDurationText(app.activeSec)}</span>
        {step === 'idle' ? (
          <>
            {props.unassigned ? (
              <QuietButton
                label={`Assign ${name} to a project`}
                onClick={() => setStep('assigning')}
              >
                Assign to project
              </QuietButton>
            ) : null}
            <QuietButton label={`Ignore ${name}`} onClick={() => setStep('ignoring')}>
              Ignore app
            </QuietButton>
          </>
        ) : null}
      </div>
      {step === 'ignoring' ? (
        <div className="flex flex-col gap-2">
          <p>
            Ignore {name}? Avchetan stops counting it, and its past screen time is deleted on all
            your devices. You can take it off the list in Settings → Screen time.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={dangerClass}
              disabled={ignore.isPending}
              onClick={() =>
                ignore.mutate(
                  { app: app.app, appName: app.appName },
                  { onSuccess: () => setStep('idle') },
                )
              }
            >
              {ignore.isPending ? 'Ignoring…' : 'Ignore and delete'}
            </button>
            <QuietButton focusOnShow disabled={ignore.isPending} onClick={() => setStep('idle')}>
              Cancel
            </QuietButton>
          </div>
          <ActionError errors={[ignore.error]} />
        </div>
      ) : null}
      {step === 'assigning' ? (
        <AssignApp app={app} today={props.today} onDone={() => setStep('idle')} />
      ) : null}
    </li>
  );
}

/** **Assign to project**: a rule from now on, then the offer for the last 7 days. */
function AssignApp(props: { app: ScreenAppTime; today: string; onDone: () => void }) {
  const { app, today } = props;
  const name = displayAppName(app.app, app.appName);
  const { store, timeZone } = useServices();
  const projects = useProjects();
  const assign = useAction('screen.assignApp');
  const move = useAction('screen.moveRecent');
  const selectId = useId();
  const [projectId, setProjectId] = useState('');
  const [assigned, setAssigned] = useState(false);
  // Read once when the rule is made: the hour the PC is still adding to is never moved.
  const [currentHour] = useState(
    () => localHourOf(Date.parse(store.clock.now()), timeZone.current()).hour,
  );
  const unassigned = useUnassignedScreenTime(assigned ? app.app : null, today, currentHour);
  const project = projects.data?.find((row) => row.id === projectId);

  if (!assigned) {
    const choices = projects.data ?? [];
    return (
      <div className="flex flex-col gap-2">
        {choices.length === 0 ? (
          <p className="text-ink-muted">
            No projects yet. Make one on the Projects page, then come back.
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <label htmlFor={selectId}>Give {name} to</label>
            <select
              id={selectId}
              className={fieldClass}
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
            >
              <option value="">Choose a project</option>
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <QuietButton
              disabled={!projectId || assign.isPending}
              onClick={() =>
                assign.mutate({ app: app.app, projectId }, { onSuccess: () => setAssigned(true) })
              }
            >
              Assign
            </QuietButton>
          </div>
        )}
        <div>
          <QuietButton focusOnShow disabled={assign.isPending} onClick={props.onDone}>
            Cancel
          </QuietButton>
        </div>
        <ActionError errors={[assign.error]} />
      </div>
    );
  }

  const seconds = unassigned.data ?? 0;
  if (unassigned.isSuccess && seconds < 60) {
    return (
      <div className="flex items-center gap-2">
        <p>
          From now on, {name} counts for {project?.name ?? 'the project'}.
        </p>
        <QuietButton focusOnShow onClick={props.onDone}>
          OK
        </QuietButton>
      </div>
    );
  }
  if (!unassigned.isSuccess) return <ActionError errors={[unassigned.error]} />;
  return (
    <div className="flex flex-col gap-2">
      <p>
        Also give the last 7 days of {name} ({screenDurationText(seconds)}) to{' '}
        {project?.name ?? 'the project'}? Only time with no project moves.
      </p>
      <div className="flex gap-2">
        <QuietButton
          disabled={move.isPending}
          onClick={() =>
            move.mutate(
              { app: app.app, projectId, today, currentHour },
              { onSuccess: props.onDone },
            )
          }
        >
          {move.isPending ? 'Moving…' : 'Yes'}
        </QuietButton>
        <QuietButton focusOnShow disabled={move.isPending} onClick={props.onDone}>
          No, from now on
        </QuietButton>
      </div>
      <ActionError errors={[move.error]} />
    </div>
  );
}

function FocusRow(props: { block: ScreenFocusBlock; subject: string }) {
  const { block, subject } = props;
  const { timeZone } = useServices();
  const logAction = useAction('screen.logFocusBlock');
  const times = focusTimesText(block, timeZone.current());
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        <span className="flex-1">
          Focus: {times} {subject} {screenDurationText(block.activeSec)}
        </span>
        {block.logged ? (
          <span className="text-ink-muted">Logged ✓</span>
        ) : (
          <QuietButton
            label={`Log focus ${times} as an activity`}
            disabled={logAction.isPending}
            onClick={() => logAction.mutate({ id: block.id, timeZone: timeZone.current() })}
          >
            Log as activity
          </QuietButton>
        )}
      </div>
      <ActionError errors={[logAction.error]} />
    </li>
  );
}

function DeleteDay({ day }: { day: string }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useAction('screen.deleteDay');
  if (!confirming) {
    return (
      <div>
        <QuietButton onClick={() => setConfirming(true)}>Delete this day’s screen time</QuietButton>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        Delete this day’s screen time on all your devices? Activities you logged from focus blocks
        stay.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className={dangerClass}
          disabled={remove.isPending}
          onClick={() => remove.mutate({ day }, { onSuccess: () => setConfirming(false) })}
        >
          {remove.isPending ? 'Deleting…' : 'Delete'}
        </button>
        <QuietButton focusOnShow disabled={remove.isPending} onClick={() => setConfirming(false)}>
          Cancel
        </QuietButton>
      </div>
      <ActionError errors={[remove.error]} />
    </div>
  );
}
