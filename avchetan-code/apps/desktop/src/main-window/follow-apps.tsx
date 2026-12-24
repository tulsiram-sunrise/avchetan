import {
  DEFAULT_FOLLOW_APPS,
  FOLLOW_MINUTE_CHOICES,
  type FollowMinutes,
  type ScreenTimeSettings,
} from '@avchetan/core';
import { AppListField } from './app-list-field';
import { fieldClass } from './ui';

/**
 * Settings → Screen time → *Apps that follow your project* (screen-time-projects.md §4): a short
 * visit to one of these that names no project counts for the project before it.
 */
export function FollowApps(props: {
  apps: string[];
  minutes: FollowMinutes;
  disabled: boolean;
  onChange: (changes: Partial<Pick<ScreenTimeSettings, 'followApps' | 'followMin'>>) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <AppListField
        intro="Apps that follow your project: a short visit to one of these, with no rule or word of its own, counts for the project you were on just before (a browser tab with the docs, a terminal, a quick chat)."
        addLabel="Add an app that follows your project"
        placeholder="Program file, e.g. Obsidian.exe"
        defaults={DEFAULT_FOLLOW_APPS}
        apps={props.apps}
        disabled={props.disabled}
        onChange={(followApps) => props.onChange({ followApps })}
      />
      <label className="flex flex-wrap items-center gap-2 text-sm">
        A visit follows if it lasts up to
        <select
          className={fieldClass}
          value={props.minutes}
          disabled={props.disabled}
          onChange={(event) =>
            props.onChange({ followMin: Number(event.target.value) as FollowMinutes })
          }
        >
          {FOLLOW_MINUTE_CHOICES.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? 'never (off)' : `${minutes} minutes`}
            </option>
          ))}
        </select>
        ; a longer one stays No project
      </label>
    </div>
  );
}
