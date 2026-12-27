import {
  DEFAULT_WATCH_APPS,
  FOCUS_MIN,
  IDLE_CUTOFF_CHOICES,
  loadScreenTimeSettings,
  SAVE_EVERY_MIN,
  SCREEN_WEEKDAYS,
  type ScreenSchedule,
  type ScreenTimeSettings,
  saveScreenTimeSettings,
} from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { GUIDE_URL, openExternal } from '../help';
import { emitAppEvent } from '../native/events';
import { useServices } from '../services-context';
import { AppListField } from './app-list-field';
import { SuggestSites } from './browser-word';
import { FollowApps } from './follow-apps';
import { NeverNameApps } from './never-name-apps';
import { GoalsSetting } from './screen-goals';
import { RuleSuggestionsSetting } from './screen-time-assign';
import { DeleteScreenTime, IgnoredApps } from './screen-time-data';
import { ActionError, fieldClass } from './ui';

const log = createLogger('settings');

export const screenSettingsKey = ['settings', 'screen-time'] as const;

const DAY_LABELS: Record<(typeof SCREEN_WEEKDAYS)[number], string> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

/** Reads and saves screen time's settings; the dock re-reads them and tells the collector. */
export function useScreenTimeSettings() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: screenSettingsKey,
    queryFn: () => loadScreenTimeSettings(store),
  });
  const change = useMutation({
    mutationFn: (changes: Partial<ScreenTimeSettings>) => saveScreenTimeSettings(store, changes),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: screenSettingsKey });
      void queryClient.invalidateQueries({ queryKey: ['screen_time', 'suggestions'] });
      emitAppEvent('logs:changed', { tables: ['settings'] }).catch(() =>
        log.warn('could not announce a screen time settings change'),
      );
    },
  });
  return { settings, change };
}

/** A whole number of minutes in a range, saved when it is valid and the field is left. */
function MinutesField(props: {
  label: string;
  value: number;
  range: { min: number; max: number };
  disabled: boolean;
  onSave: (minutes: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? String(props.value);
  const parsed = Number(shown);
  const valid = Number.isInteger(parsed) && parsed >= props.range.min && parsed <= props.range.max;
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      {props.label}
      <input
        type="number"
        className={`${fieldClass} w-20`}
        min={props.range.min}
        max={props.range.max}
        step={1}
        value={shown}
        disabled={props.disabled}
        aria-invalid={!valid}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => {
          if (valid && parsed !== props.value) props.onSave(parsed);
          if (valid) setTyped(null);
        }}
      />
      minutes
      {valid ? null : (
        <span className="text-danger">
          A whole number from {props.range.min} to {props.range.max}
        </span>
      )}
    </label>
  );
}

function ScheduleFields(props: {
  schedule: ScreenSchedule;
  disabled: boolean;
  onChange: (schedule: ScreenSchedule) => void;
}) {
  const { schedule } = props;
  const set = (changes: Partial<ScreenSchedule>) => props.onChange({ ...schedule, ...changes });
  return (
    <fieldset className="flex flex-col gap-2 text-sm" disabled={props.disabled}>
      <legend className="mb-1">When it records</legend>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name="screen-schedule"
          checked={schedule.mode === 'always'}
          onChange={() => set({ mode: 'always' })}
        />
        Always
      </label>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name="screen-schedule"
          checked={schedule.mode === 'hours'}
          onChange={() => set({ mode: 'hours' })}
        />
        Only these hours
      </label>
      {schedule.mode === 'hours' ? (
        <div className="ml-6 flex flex-col gap-2">
          <div className="flex flex-wrap gap-3">
            {SCREEN_WEEKDAYS.map((day) => (
              <label key={day} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={schedule.days.includes(day)}
                  onChange={(event) =>
                    set({
                      days: event.target.checked
                        ? SCREEN_WEEKDAYS.filter((d) => d === day || schedule.days.includes(d))
                        : schedule.days.filter((d) => d !== day),
                    })
                  }
                />
                {DAY_LABELS[day]}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              From
              <input
                type="time"
                className={fieldClass}
                value={schedule.start}
                onChange={(event) => event.target.value && set({ start: event.target.value })}
              />
            </label>
            <label className="flex items-center gap-2">
              to
              <input
                type="time"
                className={fieldClass}
                value={schedule.end}
                onChange={(event) => event.target.value && set({ end: event.target.value })}
              />
            </label>
          </div>
          {schedule.end <= schedule.start ? (
            <p className="text-ink-muted">Ends the next morning.</p>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

/** Settings → Screen time (docs/product/screen-time.md §1). */
export function ScreenTimeSetting() {
  const { settings, change } = useScreenTimeSettings();
  const current = settings.data;
  const busy = !current || change.isPending;
  const off = busy || !current?.enabled;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Screen time</h2>
      <p className="text-sm text-ink-muted">
        Counts how long each app is in front on this PC, by hour and project. Only app names and
        totals are kept, never window titles. Apps on the window context deny-list are never
        recorded.{' '}
        <button
          type="button"
          className="underline"
          onClick={() =>
            void openExternal(`${GUIDE_URL}/screen-time`).catch(() =>
              log.warn('could not open a link'),
            )
          }
        >
          How it works
        </button>
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={current?.enabled ?? false}
          disabled={busy}
          onChange={(event) => change.mutate({ enabled: event.target.checked, offered: true })}
        />
        Record screen time on this PC
      </label>
      {current ? (
        <>
          <ScheduleFields
            schedule={current.schedule}
            disabled={off}
            onChange={(schedule) => change.mutate({ schedule })}
          />
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Count me as away after
            <select
              className={fieldClass}
              value={current.idleCutoffMin}
              disabled={off}
              onChange={(event) =>
                change.mutate({
                  idleCutoffMin: Number(event.target.value) as ScreenTimeSettings['idleCutoffMin'],
                })
              }
            >
              {IDLE_CUTOFF_CHOICES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} {minutes === 1 ? 'minute' : 'minutes'}
                </option>
              ))}
            </select>
            without keyboard or mouse
          </label>
          <AppListField
            intro="Apps that count while you watch (calls and videos keep counting without keyboard or mouse):"
            addLabel="Add an app that counts while you watch"
            placeholder="Program file, e.g. Zoom.exe"
            defaults={DEFAULT_WATCH_APPS}
            apps={current.watchApps}
            disabled={off}
            onChange={(watchApps) => change.mutate({ watchApps })}
          />
          <FollowApps
            apps={current.followApps}
            minutes={current.followMin}
            disabled={off}
            onChange={(changes) => change.mutate(changes)}
          />
          <NeverNameApps
            never={current.neverNameApps}
            disabled={off}
            onChange={(neverNameApps) => change.mutate({ neverNameApps })}
          />
          <SuggestSites
            on={current.suggestSites}
            disabled={off}
            onChange={(suggestSites) => change.mutate({ suggestSites })}
          />
          <MinutesField
            label="A focus block is at least"
            value={current.focusMin}
            range={FOCUS_MIN}
            disabled={off}
            onSave={(focusMin) => change.mutate({ focusMin })}
          />
          <MinutesField
            label="Save every"
            value={current.saveEveryMin}
            range={SAVE_EVERY_MIN}
            disabled={off}
            onSave={(saveEveryMin) => change.mutate({ saveEveryMin })}
          />
          <p className="text-sm text-ink-muted">
            It also saves when you lock the PC, it sleeps, you pause it or quit Avchetan, and at
            midnight. If Avchetan stops suddenly, at most the time since the last save is lost. The
            tray menu pauses screen time with window context for an hour, and has{' '}
            <strong>Forget the last hour</strong>.
          </p>
        </>
      ) : null}
      <ActionError errors={[change.error]} />
      {/* Synced: they work whether or not this PC records. */}
      <GoalsSetting />
      <RuleSuggestionsSetting />
      <IgnoredApps />
      <DeleteScreenTime />
    </section>
  );
}
