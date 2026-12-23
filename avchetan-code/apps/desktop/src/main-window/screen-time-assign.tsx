import {
  displayAppName,
  localHourOf,
  ruleSuggestionText,
  type ScreenAppTime,
  screenDurationText,
} from '@avchetan/core';
import { useEffect, useId, useRef, useState } from 'react';
import { useRuleSuggestions, useToday, useUnassignedScreenTime } from '../queries/days';
import { useAction, useProjects } from '../queries/organize';
import { useServices } from '../services-context';
import { ActionError, fieldClass, QuietButton } from './ui';

/**
 * Rule suggestions (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions): apps with
 * more than 2 hours and no project in the last 7 days. The card shows the first, Settings → Screen
 * time all of them. **Link** opens Assign to project; **Not this app** hides it on this device.
 */
export function RuleSuggestions(props: { today: string; limit?: number }) {
  const suggestions = useRuleSuggestions(props.today);
  const hide = useAction('screen.hideSuggestion');
  // Kept here, not in the list: the rule takes the app off the list before the 7-day offer.
  const [linking, setLinking] = useState<ScreenAppTime | null>(null);
  // After **Not this app** the row goes; focus moves to this line instead of being lost.
  const [hidden, setHidden] = useState<string | null>(null);
  const hiddenRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (hidden) hiddenRef.current?.focus();
  }, [hidden]);
  if (linking) {
    return (
      <div className="mb-2 text-sm">
        <AssignApp app={linking} today={props.today} onDone={() => setLinking(null)} />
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
        {rows.map((app) => {
          const name = displayAppName(app.app, app.appName);
          return (
            <li key={app.app} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{ruleSuggestionText(app)}</span>
              <QuietButton label={`Link ${name} to a project`} onClick={() => setLinking(app)}>
                Link
              </QuietButton>
              <QuietButton
                label={`Don't suggest ${name} again`}
                disabled={hide.isPending}
                onClick={() => hide.mutate({ app: app.app }, { onSuccess: () => setHidden(name) })}
              >
                Not this app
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

/** Settings → Screen time → **Suggestions**: every app the card would suggest. */
export function RuleSuggestionsSetting() {
  const today = useToday();
  const suggestions = useRuleSuggestions(today);
  return (
    <div className="flex flex-col gap-1 text-sm">
      <h3 className="font-medium">Suggestions</h3>
      {suggestions.data && suggestions.data.length === 0 ? (
        <p className="text-ink-muted">
          None. An app with more than 2 hours and no project in the last 7 days shows here.
        </p>
      ) : (
        <RuleSuggestions today={today} />
      )}
    </div>
  );
}

/** **Assign to project**: a rule from now on, then the offer for the last 7 days. */
export function AssignApp(props: { app: ScreenAppTime; today: string; onDone: () => void }) {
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
