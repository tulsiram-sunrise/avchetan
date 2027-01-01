import {
  type DayScreenTime,
  deviceSplitText,
  displayAppName,
  focusTimesText,
  HOURS_KEPT_TEXT,
  type ScreenFocusBlock,
  screenDurationText,
} from '@avchetan/core';
import { useState } from 'react';
import { useDayScreenTime } from '../queries/days';
import { useAction, useProjects } from '../queries/organize';
import { useServices } from '../services-context';
import { AppIcon } from './app-icon';
import { DangerButton } from './buttons';
import { GoalLines } from './screen-goals';
import { RuleSuggestions } from './screen-time-assign';
import { ScreenTimeHours } from './screen-time-hours';
import { ProjectRow } from './screen-time-projects';
import { useScreenTimeSettings } from './screen-time-setting';
import { ActionError, panelClass, QuietButton } from './ui';

/**
 * The day's screen time from every device, collapsed under the day's cards
 * (docs/product/screen-time.md#4-the-screen-time-card). No card on a day without screen time;
 * on today, with screen time off, a line to turn it on.
 */
/** `defaultOpen`: the Screen time page shows the details at once. */
export function ScreenTimeCard(props: { day: string; today: string; defaultOpen?: boolean }) {
  const { day, today } = props;
  const screen = useDayScreenTime(day);
  const { settings, change } = useScreenTimeSettings();
  const [open, setOpen] = useState(props.defaultOpen ?? false);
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

  const split = deviceSplitText(data.devices);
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
      {split ? <p className="mb-2 text-sm text-ink-muted">{split}</p> : null}
      {day === today ? <GoalLines today={today} /> : null}
      {day === today ? <RuleSuggestions today={today} limit={1} /> : null}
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
      {data.hoursFolded ? (
        <p className="text-sm text-ink-muted">{HOURS_KEPT_TEXT}</p>
      ) : (
        <ScreenTimeHours hours={data.hours} devices={data.devices} />
      )}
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

function FocusRow(props: { block: ScreenFocusBlock; subject: string }) {
  const { block, subject } = props;
  const { timeZone } = useServices();
  const logAction = useAction('screen.logFocusBlock');
  const times = focusTimesText(block, timeZone.current());
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        {block.app && !block.projectId ? (
          <AppIcon app={block.app} name={displayAppName(block.app, block.app)} />
        ) : null}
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
        <DangerButton onClick={() => setConfirming(true)}>
          Delete this day’s screen time
        </DangerButton>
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
        <DangerButton
          solid
          disabled={remove.isPending}
          onClick={() => remove.mutate({ day }, { onSuccess: () => setConfirming(false) })}
        >
          {remove.isPending ? 'Deleting…' : 'Delete'}
        </DangerButton>
        <QuietButton focusOnShow disabled={remove.isPending} onClick={() => setConfirming(false)}>
          Cancel
        </QuietButton>
      </div>
      <ActionError errors={[remove.error]} />
    </div>
  );
}
