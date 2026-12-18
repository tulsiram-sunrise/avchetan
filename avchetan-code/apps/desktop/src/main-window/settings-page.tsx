import { createLogger, systemTimeZone, toAppError } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getVersion } from '@tauri-apps/api/app';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';
import { useEffect, useMemo, useState } from 'react';
import { GUIDE_URL, openExternal, REPORT_PROBLEM_URL } from '../help';
import { HelpLink } from '../help-link';
import { emitAppEvent } from '../native/events';
import { useBriefSettings, useSaveBriefSettings } from '../queries/brief';
import {
  useSetSubmitKey,
  useSetTimeZone,
  useSubmitKey,
  useTimeZoneChoice,
} from '../queries/settings';
import { AUTOSTART_AVAILABLE } from '../services/autostart';
import { changeHotkey } from '../services/hotkey';
import {
  loadSettingsTab,
  SETTINGS_TABS,
  type SettingsTab,
  saveSettingsTab,
} from '../services/settings-tabs';
import type { SubmitKey } from '../services/submit-key';
import { useServices } from '../services-context';
import { useAppEvent } from '../use-app-event';
import { AiModelsSetting } from './ai-models-setting';
import { AppLockSetting } from './app-lock-setting';
import { ClipboardSnapSetting } from './clipboard-snap-setting';
import { CommandsSetting } from './commands-setting';
import { DataSetting } from './data-setting';
import { DetailedLogSetting } from './detailed-log-setting';
import { HubSetting } from './hub-setting';
import { LearnedSetting } from './learned-setting';
import { PrivateTagsSetting } from './private-tags-setting';
import { RemindersSetting } from './reminders-setting';
import { ScreenTimeSetting } from './screen-time-setting';
import { SeeThroughSetting } from './see-through-setting';
import { SyncSetting } from './sync-setting';
import { ActionError, QuietButton } from './ui';
import { UsageSetting } from './usage-setting';
import { VoiceSetting } from './voice-setting';
import { WindowContextSetting } from './window-context-setting';

const log = createLogger('settings');

function openView(view: 'setup' | 'check') {
  void emitAppEvent('main:navigate', { view }).catch(() =>
    log.warn('could not open view', { view }),
  );
}

function TabContent({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case 'ai':
      return (
        <>
          <AiModelsSetting />
          <PrivateTagsSetting />
          <LearnedSetting />
          <UsageSetting />
        </>
      );
    case 'capture':
      return (
        <>
          <ShortcutSetting />
          <SubmitKeySetting />
          <SeeThroughSetting />
          <CommandsSetting />
          <WindowContextSetting />
          <ClipboardSnapSetting />
        </>
      );
    case 'voice':
      return <VoiceSetting />;
    case 'screen':
      return <ScreenTimeSetting />;
    case 'brief':
      return <DailyBriefSetting />;
    case 'privacy':
      return <AppLockSetting />;
    case 'hub':
      return (
        <>
          <HubSetting />
          <SyncSetting />
        </>
      );
    case 'data':
      return <DataSetting />;
    case 'general':
      return (
        <>
          <section className="flex flex-col gap-2">
            <h2 className="font-medium">Setup</h2>
            <p className="text-sm text-ink-muted">
              The Setup check tests everything and says what to fix. Run setup again to change how
              this PC syncs and organizes.
            </p>
            <div className="flex gap-2">
              <QuietButton onClick={() => openView('check')}>Setup check</QuietButton>
              <QuietButton onClick={() => openView('setup')}>Run setup again</QuietButton>
            </div>
          </section>
          <RemindersSetting />
          <TimeZoneSetting />
          <AutostartSetting />
          <AboutSetting />
        </>
      );
  }
}

/** Settings in tabs, one group at a time; the last tab used is shown again. */
export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>(loadSettingsTab);
  const choose = (next: SettingsTab) => {
    setTab(next);
    saveSettingsTab(next);
  };
  // Another window or page asked for a tab ("Open Settings" in the Setup check, the dock).
  useAppEvent('main:navigate', (payload) => {
    if (payload.view === 'settings' && payload.tab) choose(payload.tab);
  });
  // In a narrow window the tabs scroll sideways: keep the chosen one in sight.
  useEffect(() => {
    document
      .getElementById(`settings-tab-${tab}`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  return (
    // The tabs run across the page on one line (sideways scroll when narrow); fields stay narrow.
    <div className="flex flex-col gap-6">
      <div
        role="tablist"
        aria-label="Settings"
        className="flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-line)] [scrollbar-width:thin]"
      >
        {SETTINGS_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`settings-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="settings-panel"
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-1.5 text-sm ${
              tab === item.id
                ? 'border-accent font-medium text-accent'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
            onClick={() => choose(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="settings-panel"
        aria-labelledby={`settings-tab-${tab}`}
        className="flex max-w-xl flex-col gap-6"
      >
        <TabContent tab={tab} />
      </div>
    </div>
  );
}

function AboutSetting() {
  const { files } = useServices().platform;
  const version = useQuery({ queryKey: ['native', 'version'], queryFn: getVersion });
  const openLogs = useMutation({ mutationFn: () => files.openFolder('logs') });
  const open = (url: string) => () =>
    void openExternal(url).catch(() => log.warn('could not open a link'));

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">About</h2>
      <p className="text-sm text-ink-muted">Avchetan {version.data ?? ''}</p>
      <div className="flex gap-2">
        <QuietButton onClick={open(`${GUIDE_URL}/`)}>User guide</QuietButton>
        <QuietButton onClick={open(REPORT_PROBLEM_URL)}>Report a problem</QuietButton>
      </div>
      <p className="pt-2 text-sm text-ink-muted">
        The log records what Avchetan did and any error codes, never what you wrote. Attach it to a
        problem report when asked.
      </p>
      <div className="flex gap-2">
        <QuietButton onClick={() => openLogs.mutate()}>Open log folder</QuietButton>
      </div>
      <ActionError errors={[openLogs.error]} />
      <DetailedLogSetting />
    </section>
  );
}

const SUBMIT_KEY_OPTIONS: { value: SubmitKey; label: string }[] = [
  { value: 'enter', label: 'Enter saves, Shift+Enter starts a new line' },
  { value: 'shift_enter', label: 'Shift+Enter saves, Enter starts a new line' },
];

function SubmitKeySetting() {
  const current = useSubmitKey();
  const change = useSetSubmitKey();
  const selected = change.isPending ? change.variables : current.data;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-2 font-medium">Saving an entry</legend>
      {SUBMIT_KEY_OPTIONS.map((option) => (
        <label key={option.value} className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="submit-key"
            value={option.value}
            checked={selected === option.value}
            disabled={!current.isSuccess}
            onChange={() => change.mutate(option.value)}
          />
          {option.label}
        </label>
      ))}
      {change.isError ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(change.error).code} />
        </p>
      ) : null}
    </fieldset>
  );
}

function ShortcutSetting() {
  const { store, platform } = useServices();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ['native', 'hotkey'],
    queryFn: () => platform.shell.hotkeyStatus(),
  });
  const [value, setValue] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (shortcut: string) => changeHotkey(store, platform.shell, shortcut),
    onSuccess: (next) => {
      queryClient.setQueryData(['native', 'hotkey'], next);
      if (next.registered) setValue(null);
    },
  });

  const current = status.data?.shortcut ?? '';
  const failedCode =
    change.data && !change.data.registered
      ? (change.data.error ?? 'hotkey_unavailable')
      : change.error
        ? toAppError(change.error).code
        : null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Shortcut</h2>
      <p className="text-sm text-ink-muted">
        Press this anywhere in Windows to open the capture box.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (value?.trim()) change.mutate(value.trim());
        }}
      >
        <input
          aria-label="Shortcut"
          className="w-56 rounded-lg border border-line bg-surface-raised px-3 py-1.5 text-sm"
          value={value ?? current}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Ctrl+Shift+Space"
        />
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
          disabled={change.isPending || value === null || value.trim() === current}
        >
          Save
        </button>
      </form>
      {failedCode ? (
        <p role="alert" className="text-sm text-danger">
          That shortcut can't be used (another app may own it). Try another.{' '}
          <HelpLink code={failedCode} />
        </p>
      ) : null}
    </section>
  );
}

function DailyBriefSetting() {
  const settings = useBriefSettings();
  const save = useSaveBriefSettings();
  const [time, setTime] = useState<string | null>(null);
  const shown = time ?? settings.data?.time ?? '';

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Daily brief</h2>
      <p className="text-sm text-ink-muted">
        A short look back at each day with entries, at the top of the day in Days, with a
        notification when it's ready. Made by your answers model, or by your hub.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={settings.data?.enabled ?? true}
          disabled={!settings.isSuccess || save.isPending}
          onChange={(event) => save.mutate({ enabled: event.target.checked })}
        />
        Make a daily brief
      </label>
      <label className="flex items-center gap-2 text-sm">
        At
        <input
          type="time"
          aria-label="Brief time"
          className="rounded-lg border border-line bg-surface-raised px-2 py-1 text-sm"
          value={shown}
          disabled={!settings.isSuccess || !settings.data?.enabled || save.isPending}
          onChange={(event) => setTime(event.target.value)}
          onBlur={() => {
            if (time && time !== settings.data?.time) {
              save.mutate({ time }, { onSettled: () => setTime(null) });
            }
          }}
        />
      </label>
      {save.isError ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(save.error).code} />
        </p>
      ) : null}
    </section>
  );
}

function TimeZoneSetting() {
  const choice = useTimeZoneChoice();
  const change = useSetTimeZone();
  const zones = useMemo(() => Intl.supportedValuesOf('timeZone'), []);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Time zone</h2>
      <p className="text-sm text-ink-muted">
        Decides which day an entry belongs to, and what "tomorrow" means. A day ends at midnight.
      </p>
      <select
        aria-label="Time zone"
        className="w-72 rounded-lg border border-line bg-surface-raised px-3 py-1.5 text-sm"
        value={choice.data ?? ''}
        disabled={!choice.isSuccess || change.isPending}
        onChange={(event) => change.mutate(event.target.value || null)}
      >
        <option value="">Same as Windows ({systemTimeZone()})</option>
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone}
          </option>
        ))}
      </select>
      {change.isError ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(change.error).code} />
        </p>
      ) : null}
    </section>
  );
}

function AutostartSetting() {
  const queryClient = useQueryClient();
  const enabled = useQuery({
    queryKey: ['native', 'autostart'],
    queryFn: isEnabled,
    enabled: AUTOSTART_AVAILABLE,
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => (on ? enable() : disable()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['native', 'autostart'] }),
  });

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Start with Windows</h2>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled.data ?? false}
          disabled={!enabled.isSuccess || toggle.isPending}
          onChange={(event) => toggle.mutate(event.target.checked)}
        />
        Start Avchetan when I sign in, so the shortcut always works
      </label>
      {AUTOSTART_AVAILABLE ? null : (
        <p className="text-sm text-ink-muted">
          Not in a development build: it would replace the installed app's start-up entry.
        </p>
      )}
    </section>
  );
}
