import {
  displayAppName,
  type ScreenCardApp,
  type ScreenProjectTime,
  screenDurationText,
} from '@avchetan/core';
import { useState } from 'react';
import { useAction } from '../queries/organize';
import { AppIcon } from './app-icon';
import { AssignApp } from './screen-time-assign';
import { ActionError, dangerSmallClass, QuietButton } from './ui';

/** A project on the Screen time card; opened, its apps: the PCs' first, then the phone's. */
export function ProjectRow(props: {
  project: ScreenProjectTime;
  name: string;
  share: number;
  today: string;
}) {
  const { project, name } = props;
  const [open, setOpen] = useState(false);
  const phoneApps = project.apps.filter((app) => app.onPhone);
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
          {project.apps
            .filter((app) => !app.onPhone)
            .map((app) => (
              <AppRow
                key={app.app.toLowerCase()}
                app={app}
                unassigned={project.projectId === null}
                today={props.today}
              />
            ))}
          {phoneApps.length > 0 ? (
            <li className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-muted">Phone</span>
              <ul aria-label={`Phone apps in ${name}`} className="flex flex-col gap-1">
                {phoneApps.map((app) => (
                  <AppRow
                    key={app.app.toLowerCase()}
                    app={app}
                    unassigned={project.projectId === null}
                    today={props.today}
                  />
                ))}
              </ul>
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

type AppStep = 'idle' | 'ignoring' | 'assigning';

function AppRow(props: { app: ScreenCardApp; unassigned: boolean; today: string }) {
  const { app } = props;
  const name = displayAppName(app.app, app.appName);
  const [step, setStep] = useState<AppStep>('idle');
  const ignore = useAction('screen.ignoreApp');
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        <AppIcon app={app.app} name={name} />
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
      {app.names.length > 0 ? (
        // Folders, solutions and design files from the title (ADR-0039).
        <p className="ml-2 truncate text-xs text-ink-muted">
          {app.names
            .slice(0, 5)
            .map(({ name: each, activeSec }) => `${each} ${screenDurationText(activeSec)}`)
            .join(' · ')}
          {app.names.length > 5 ? ' · …' : ''}
        </p>
      ) : null}
      {step === 'ignoring' ? (
        <div className="flex flex-col gap-2">
          <p>
            Ignore {name}? Avchetan stops counting it, and its past screen time is deleted on all
            your devices. You can take it off the list in Settings → Screen time.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={dangerSmallClass}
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
        <AssignApp
          app={app}
          names={app.names.map(({ name: each }) => each)}
          today={props.today}
          onDone={() => setStep('idle')}
        />
      ) : null}
    </li>
  );
}
