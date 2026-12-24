import { isDenied, NAMED_APP_GROUPS } from '@avchetan/core';

/**
 * Settings → Screen time → *Never keep names for these apps* (screen-time-projects.md §3): for
 * editors, IDEs and design tools, each hour keeps the folder, solution or design file their title
 * names. Unticking an app adds its file names to the setting; nothing else is ever named.
 */
export function NeverNameApps(props: {
  never: string[];
  disabled: boolean;
  onChange: (never: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm">
      <legend>Keep the project name from these apps' titles</legend>
      <p className="text-ink-muted">
        The folder, solution or design file, never the file you're editing, a page or a document. It
        shows under the app on the Screen time card. Untick an app to keep only its time.
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {NAMED_APP_GROUPS.map(({ label, apps }) => {
          const kept = apps.every((app) => !isDenied(app, props.never));
          return (
            <li key={label}>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={kept}
                  disabled={props.disabled}
                  onChange={(event) =>
                    props.onChange(
                      event.target.checked
                        ? props.never.filter((app) => !isDenied(app, apps))
                        : [...props.never.filter((app) => !isDenied(app, apps)), ...apps],
                    )
                  }
                />
                {label}
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
