import {
  displayAppName,
  localHourOf,
  ruleSuggestionText,
  type ScreenAppTime,
  type ScreenSuggestion,
  screenDurationText,
} from '@avchetan/core';
import { useEffect, useId, useRef, useState } from 'react';
import { useRuleSuggestions, useToday, useUnassignedScreenTime } from '../queries/days';
import { useAction, useProjects } from '../queries/organize';
import { useServices } from '../services-context';
import { AppIcon } from './app-icon';
import { LinkBrowserWord } from './browser-word';
import { ActionError, fieldClass, QuietButton } from './ui';

/**
 * Rule suggestions (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions, and names
 * from screen-time-projects.md §5): time with no project in the last 7 days. The card shows the
 * first, Settings → Screen time all of them. **Link** opens Assign to project (with a project whose
 * name looks the same already chosen); **Not this app** or **Not this name** hides it here.
 */
export function RuleSuggestions(props: { today: string; limit?: number }) {
  const suggestions = useRuleSuggestions(props.today);
  const hide = useAction('screen.hideSuggestion');
  // Kept here, not in the list: the rule takes the app off the list before the 7-day offer.
  const [linking, setLinking] = useState<ScreenSuggestion | null>(null);
  // After **Not this…** the row goes; focus moves to this line instead of being lost.
  const [hidden, setHidden] = useState<string | null>(null);
  const hiddenRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (hidden) hiddenRef.current?.focus();
  }, [hidden]);
  if (linking?.browser) {
    return (
      <LinkBrowserWord
        site={linking.browser.site?.name ?? null}
        browser={displayAppName(linking.app, linking.appName)}
        today={props.today}
        onDone={() => setLinking(null)}
      />
    );
  }
  if (linking) {
    return (
      <div className="mb-2 text-sm">
        <AssignApp
          app={linking}
          names={linking.contextName ? [linking.contextName] : []}
          projectId={linking.project?.id}
          today={props.today}
          onDone={() => setLinking(null)}
        />
      </div>
    );
  }
  const rows = (suggestions.data ?? []).slice(0, props.limit ?? Number.POSITIVE_INFINITY);
  const hiddenLine = hidden ? (
    <p role="status" tabIndex={-1} ref={hiddenRef} className="text-ink-muted">
      Avchetan won't suggest {hidden} again.
    </p>
  ) : null;
  if (rows.length === 0)
    return hiddenLine ? <div className="mb-2 text-sm">{hiddenLine}</div> : null;
  return (
    <div className="mb-2 flex flex-col gap-1 text-sm">
      <ul aria-label="Suggestions" className="flex flex-col gap-1">
        {rows.map((row) => {
          const app = displayAppName(row.app, row.appName);
          const subject = row.contextName ? `"${row.contextName}"` : app;
          const link = linkButton(row, subject);
          return (
            <li
              key={`${row.app}|${row.contextName ?? ''}`}
              className="flex flex-wrap items-center gap-2"
            >
              <AppIcon app={row.app} name={app} />
              <span className="flex-1">{ruleSuggestionText(row)}</span>
              <QuietButton label={link.label} onClick={() => setLinking(row)}>
                {link.text}
              </QuietButton>
              <QuietButton
                label={`Don't suggest ${subject} again`}
                disabled={hide.isPending}
                onClick={() =>
                  hide.mutate(
                    { app: row.app, contextName: row.contextName },
                    { onSuccess: () => setHidden(subject) },
                  )
                }
              >
                {row.contextName ? 'Not this name' : 'Not this app'}
              </QuietButton>
            </li>
          );
        })}
      </ul>
      {hiddenLine}
      <ActionError errors={[hide.error]} />
    </div>
  );
}

/** What a suggestion's first button says, and its name for a screen reader. */
function linkButton({ browser, project }: ScreenSuggestion, subject: string) {
  if (browser) {
    return browser.site
      ? { text: 'Link', label: `Link ${browser.site.name} to a project` }
      : { text: 'Choose a word', label: `Choose a word for ${subject}` };
  }
  return project
    ? { text: `Link to ${project.name}`, label: `Link ${subject} to ${project.name}` }
    : { text: 'Link', label: `Link ${subject} to a project` };
}

/** Settings → Screen time → **Suggestions**: everything the card would suggest. */
export function RuleSuggestionsSetting() {
  const today = useToday();
  const suggestions = useRuleSuggestions(today);
  return (
    <div className="flex flex-col gap-1 text-sm">
      <h3 className="font-medium">Suggestions</h3>
      {suggestions.data && suggestions.data.length === 0 ? (
        <p className="text-ink-muted">
          None. An app, or a folder in an editor, with more than 2 hours and no project in the last
          7 days shows here.
        </p>
      ) : (
        <RuleSuggestions today={today} />
      )}
    </div>
  );
}

/**
 * **Assign to project** (screen-time-projects.md §5): for an app with names, *Only "client-site"*
 * (a recognition word of the project, so it works in every app; chosen first) or *Any Visual
 * Studio Code window* (the app's default). Then the offer for the last 7 days of that choice.
 */
export function AssignApp(props: {
  app: ScreenAppTime;
  /** The app's names, most first; empty for an app without any. */
  names: readonly string[];
  /** A project to choose first, from a suggestion. */
  projectId?: string | undefined;
  today: string;
  onDone: () => void;
}) {
  const { app, today } = props;
  const appName = displayAppName(app.app, app.appName);
  const { store, timeZone } = useServices();
  const projects = useProjects();
  const assignApp = useAction('screen.assignApp');
  const assignName = useAction('screen.assignName');
  const move = useAction('screen.moveRecent');
  const selectId = useId();
  const choiceName = useId();
  const [projectId, setProjectId] = useState(props.projectId ?? '');
  // A name, or null for every window of the app.
  const [target, setTarget] = useState<string | null>(props.names[0] ?? null);
  const [assigned, setAssigned] = useState(false);
  // Read once when the rule is made: the hour the PC is still adding to is never moved.
  const [currentHour] = useState(
    () => localHourOf(Date.parse(store.clock.now()), timeZone.current()).hour,
  );
  const unassigned = useUnassignedScreenTime(assigned ? app.app : null, today, currentHour, target);
  const project = projects.data?.find((row) => row.id === projectId);
  const subject = target ? `"${target}"` : appName;
  const pending = assignApp.isPending || assignName.isPending;

  if (!assigned) {
    const choices = projects.data ?? [];
    const done = { onSuccess: () => setAssigned(true) };
    return (
      <div className="flex flex-col gap-2">
        {props.names.length > 0 ? (
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">What counts for the project</legend>
            {[...props.names, null].map((name) => (
              <label key={name ?? ''} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={choiceName}
                  checked={target === name}
                  onChange={() => setTarget(name)}
                />
                {name
                  ? `Only "${name}", in any app (a word the project recognises)`
                  : `Any ${appName} window`}
              </label>
            ))}
          </fieldset>
        ) : null}
        {choices.length === 0 ? (
          <p className="text-ink-muted">
            No projects yet. Make one on the Projects page, then come back.
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <label htmlFor={selectId}>Give {subject} to</label>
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
              disabled={!projectId || pending}
              onClick={() =>
                target
                  ? assignName.mutate({ contextName: target, projectId }, done)
                  : assignApp.mutate({ app: app.app, projectId }, done)
              }
            >
              Assign
            </QuietButton>
          </div>
        )}
        <div>
          <QuietButton focusOnShow disabled={pending} onClick={props.onDone}>
            Cancel
          </QuietButton>
        </div>
        <ActionError errors={[assignApp.error, assignName.error]} />
      </div>
    );
  }

  const seconds = unassigned.data ?? 0;
  const projectName = project?.name ?? 'the project';
  if (unassigned.isSuccess && seconds < 60) {
    return (
      <div className="flex items-center gap-2">
        <p role="status">
          From now on, {target ? `windows with "${target}"` : appName} count for {projectName}.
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
      <p role="status">
        Also give the last 7 days of {target ? `${appName} on "${target}"` : appName} (
        {screenDurationText(seconds)}) to {projectName}? Only time with no project moves.
      </p>
      <div className="flex gap-2">
        <QuietButton
          disabled={move.isPending}
          onClick={() =>
            move.mutate(
              { app: app.app, contextName: target, projectId, today, currentHour },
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
