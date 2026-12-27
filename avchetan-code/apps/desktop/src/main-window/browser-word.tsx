import { localHourOf } from '@avchetan/core';
import { useId, useState } from 'react';
import { useAction, useProjects } from '../queries/organize';
import { useServices } from '../services-context';
import { ActionError, fieldClass, QuietButton } from './ui';

/**
 * Help with browser time (docs/product/screen-time-goals.md §3): a browser's suggestion links a
 * word of its tab titles to a project, never the whole browser.
 */
export function LinkBrowserWord(props: {
  /** The work site most of the time was on, as the word to start with. */
  site: string | null;
  browser: string;
  today: string;
  onDone: () => void;
}) {
  const { store, timeZone } = useServices();
  const projects = useProjects();
  const link = useAction('screen.linkBrowserWord');
  const id = useId();
  const [typed, setTyped] = useState(props.site ?? '');
  const [projectId, setProjectId] = useState('');
  const word = typed.trim();
  const choices = projects.data ?? [];

  if (link.isSuccess) {
    const name = choices.find((row) => row.id === projectId)?.name ?? 'the project';
    return (
      <div className="mb-2 flex items-center gap-2 text-sm">
        <p role="status">
          From now on, windows with "{word}" in the title count for {name}.
        </p>
        <QuietButton focusOnShow onClick={props.onDone}>
          OK
        </QuietButton>
      </div>
    );
  }
  const save = () => {
    const now = Date.parse(store.clock.now());
    const currentHour = localHourOf(now, timeZone.current()).hour;
    link.mutate({ word, projectId, today: props.today, currentHour });
  };
  return (
    <div className="mb-2 flex flex-col gap-2 text-sm">
      {choices.length === 0 ? (
        <p className="text-ink-muted">
          No projects yet. Make one on the Projects page, then come back.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${id}-word`}>Tab titles with</label>
            <input
              id={`${id}-word`}
              className={fieldClass}
              value={typed}
              maxLength={60}
              aria-describedby={`${id}-hint`}
              onChange={(event) => setTyped(event.target.value)}
            />
            <label htmlFor={`${id}-project`}>count for</label>
            <select
              id={`${id}-project`}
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
            <QuietButton disabled={!word || !projectId || link.isPending} onClick={save}>
              Link
            </QuietButton>
          </div>
          <p id={`${id}-hint`} className="text-ink-muted">
            {props.site
              ? `If you use ${props.site} for several projects, type a narrower word instead, such as a repository's or a client's name. `
              : "Choose a word that shows in the project's tabs, such as a client's or a repository's name. "}
            The word works in every app and counts from now on: Avchetan doesn't keep titles, so the{' '}
            {props.browser} time until now stays under No project.
          </p>
        </>
      )}
      <div>
        <QuietButton focusOnShow disabled={link.isPending} onClick={props.onDone}>
          Cancel
        </QuietButton>
      </div>
      <ActionError errors={[link.error]} />
    </div>
  );
}

/** Settings → Screen time → **Suggest projects for browser time**. */
export function SuggestSites(props: {
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={props.on}
          disabled={props.disabled}
          aria-describedby={hintId}
          onChange={(event) => props.onChange(event.target.checked)}
        />
        Suggest projects for browser time
      </label>
      <p id={hintId} className="text-ink-muted">
        Notes how long a browser was on a work site such as GitHub, Jira or Google Docs, on this PC
        only and for 7 days. No other site and no title is kept. Turning it off deletes these
        minutes.
      </p>
    </div>
  );
}
