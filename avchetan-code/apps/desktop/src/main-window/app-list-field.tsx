import { displayAppName, isDenied } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useServices } from '../services-context';
import { AppIcon } from './app-icon';
import { fieldClass, QuietButton } from './ui';

/**
 * An editable list of apps by program file, as Settings → Screen time uses it twice: apps that
 * count while you watch, and apps that follow your project. Apps used lately can be added in one
 * click, and the usual ones put back.
 */
export function AppListField(props: {
  intro: string;
  /** What a screen reader says for the text box. */
  addLabel: string;
  placeholder: string;
  defaults: readonly string[];
  apps: string[];
  disabled: boolean;
  onChange: (apps: string[]) => void;
}) {
  const { platform } = useServices();
  const [typed, setTyped] = useState('');
  const recent = useQuery({
    queryKey: ['context', 'recent-apps'],
    queryFn: () => platform.shell.recentApps(),
  });
  const add = (app: string) => {
    const name = app.trim();
    if (!name || isDenied(name, props.apps)) return;
    props.onChange([...props.apps, name]);
    setTyped('');
  };
  const addable = (recent.data ?? []).filter(({ app }) => !isDenied(app, props.apps));
  const missingDefaults = props.defaults.filter((app) => !isDenied(app, props.apps));
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>{props.intro}</p>
      <ul className="flex flex-wrap gap-2">
        {props.apps.map((app) => (
          <li
            key={app.toLowerCase()}
            className="flex items-center gap-1 rounded-lg border border-line px-2 py-0.5"
          >
            <AppIcon app={app} name={displayAppName(app, app)} />
            {app}
            <button
              type="button"
              className="text-ink-muted"
              aria-label={`Remove ${app}`}
              disabled={props.disabled}
              onClick={() => props.onChange(props.apps.filter((each) => each !== app))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add(typed);
        }}
      >
        <input
          className={fieldClass}
          placeholder={props.placeholder}
          aria-label={props.addLabel}
          value={typed}
          disabled={props.disabled}
          onChange={(event) => setTyped(event.target.value)}
        />
        <QuietButton disabled={props.disabled || !typed.trim()} onClick={() => add(typed)}>
          Add
        </QuietButton>
        {addable.slice(0, 5).map(({ app, app_name }) => (
          <QuietButton key={app} disabled={props.disabled} onClick={() => add(app)}>
            + {app_name}
          </QuietButton>
        ))}
        {missingDefaults.length > 0 ? (
          <QuietButton
            disabled={props.disabled}
            onClick={() => props.onChange([...props.apps, ...missingDefaults])}
          >
            Add the usual ones back
          </QuietButton>
        ) : null}
      </form>
    </div>
  );
}
