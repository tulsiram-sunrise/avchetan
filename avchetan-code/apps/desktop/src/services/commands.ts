import {
  type CommandName,
  type CommandOutcome,
  type CommandPlan,
  type CommandReading,
  findTaught,
  isSharedCommand,
  learnFromReading,
  type OpenDeps,
  type ParsedCommand,
  planOpen,
  planPage,
  planPageWords,
  planSharedCommand,
  planTaught,
  type SharedCommandDeps,
  type UndoStack,
} from '@avchetan/core';
import type { ClientStore, Recipe, Task } from '@avchetan/db/sqlite';
import {
  localDate,
  MAX_PLAN_CHARS,
  MAX_TEACH_CHARS,
  type TimeZone,
  type UnlockOutcome,
} from '@avchetan/shared';
import { loadSyncStatus } from '@avchetan/sync';
import type { AppServices } from '../app-services';
import { emitAppEvent, type MainView } from '../native/events';
import type { LockStatus } from '../native/lock';
import { writeContext } from './actions';
import { unlockApp } from './app-lock';
import { announce } from './extraction';
import { PC_PLACES, placeTarget, TAB_ALIASES } from './open-places';
import { SETTINGS_TABS, type SettingsTab, saveSettingsTab } from './settings-tabs';

/** Core's shared commands, plus the PC's own: `/settings`, `/lock`, `/unlock`. */
export type CommandDeps = SharedCommandDeps & {
  store: ClientStore;
  timeZone: () => TimeZone;
  /** After a taught command saved an entry: organize it and sync, in the background. */
  captured: () => void;
  /** The app lock (src-tauri/src/app_lock.rs). */
  lock: {
    status(): Promise<LockStatus>;
    unlock(): Promise<UnlockOutcome>;
    lockNow(): Promise<LockStatus>;
  };
  /** Opens the main window on Settings, on `tab` when given. */
  openSettings: (tab: SettingsTab | null) => Promise<void>;
  /** Opens Settings → Capture box → Taught, and has the AI read `wish` when there is one. */
  openTeach: (wish: string) => Promise<void>;
  /** Opens *Plan my day*, and has the AI read `words` when there are any. */
  openPlan: (words: string) => Promise<void>;
  /** Opens the main window on a page. */
  openPage: (view: MainView) => Promise<void>;
};

export function commandDeps(services: AppServices, undo: UndoStack): CommandDeps {
  const { store, platform, timeZone, sync, brief, extraction } = services;
  return {
    store,
    write: writeContext(store),
    words: { device: 'PC', syncPlace: 'Settings → Hub & sync → Sync' },
    today: () => localDate(store.clock.now(), timeZone.current()),
    timeZone: timeZone.current,
    captured() {
      sync.schedule();
      void extraction.wake();
    },
    makeBrief: (day) => brief.makeNow(day),
    async syncNow() {
      await sync.syncNow();
      return (await loadSyncStatus(store)).state;
    },
    openDays: async () => {
      await platform.shell.openMain('timeline');
    },
    changed() {
      void announce(store, platform);
      sync.schedule();
    },
    undo,
    lock: {
      status: () => platform.lock.status(),
      unlock: () => unlockApp(store, platform.lock, 'Unlock Avchetan'),
      lockNow: () => platform.lock.lockNow(),
    },
    async openSearch(text) {
      // The words go with the window, or its event when it is open: in memory, never on disk.
      await platform.shell.openMain('search', null, text);
    },
    async openSettings(tab) {
      // The tab is remembered in storage both windows share, for a main window not created yet.
      if (tab) saveSettingsTab(tab);
      await platform.shell.openMain('settings');
      if (tab) await emitAppEvent('main:navigate', { view: 'settings', tab });
    },
    async openTeach(wish) {
      saveSettingsTab('capture');
      // As Search's words: in memory with the window or its event, never on disk.
      await platform.shell.openMain('settings', null, wish);
      await emitAppEvent('main:navigate', { view: 'settings', tab: 'capture' });
    },
    async openPlan(words) {
      await platform.shell.openMain('plan-day', null, words);
    },
    async openPage(view) {
      await platform.shell.openMain(view);
    },
  };
}

/** Lowercase words, without `&` and other marks: "Hub & sync" → hub, sync. */
function tabWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 0);
}

/**
 * The tab `/settings <words>` means: an alias, or a tab where every typed word starts its id or
 * a word of its name, in any case ("Hub & sync", "daily brief", "cap box").
 */
export function settingsTabFor(text: string): SettingsTab | null | 'unknown' {
  const typed = tabWords(text);
  if (typed.length === 0) return null;
  const alias = typed.length === 1 ? TAB_ALIASES[typed[0] as string] : undefined;
  if (alias) return alias;
  const tab = SETTINGS_TABS.find((item) => {
    const words = [item.id, ...tabWords(item.label)];
    return typed.every((word) => words.some((part) => part.startsWith(word)));
  });
  return tab ? tab.id : 'unknown';
}

const LOCK_OFF = 'The app lock is off. Turn it on with /settings privacy';

const UNLOCK_MESSAGES: Record<UnlockOutcome, string> = {
  verified: 'Unlocked',
  cancelled: 'Still locked',
  failed: 'Windows Hello didn’t work this time. Try again',
  unavailable: 'Windows Hello isn’t set up on this PC any more, so the app lock is now off',
};

/** `/open` and the short commands on the PC: a page of the main window, or a Settings tab. */
function openDeps(deps: CommandDeps): OpenDeps {
  return {
    platform: 'pc',
    places: PC_PLACES,
    async open(id, text) {
      const target = placeTarget(id);
      if ('tab' in target) await deps.openSettings(target.tab);
      else if ('search' in target) await deps.openSearch(text);
      else await deps.openPage(target.view);
    },
  };
}

async function lockNow({ lock }: CommandDeps): Promise<string> {
  const status = await lock.status();
  if (!status.enabled) return LOCK_OFF;
  await lock.lockNow();
  return 'Locked';
}

/** `/teach`: the AI's reading is shown in Settings to check, so Enter saves nothing. */
function planTeach(deps: CommandDeps, wish: string): CommandPlan {
  if (wish.length > MAX_TEACH_CHARS) {
    const message = `Say it in ${MAX_TEACH_CHARS} characters or fewer`;
    return { kind: 'error', code: 'teach_not_possible', message };
  }
  return {
    kind: 'run',
    label: wish
      ? 'Ask the AI to make this, then check it in Settings before it is saved'
      : 'Open Settings to teach Avchetan something',
    async run() {
      await deps.openTeach(wish);
      return { message: 'Opened Settings → Capture box → Taught', undo: null };
    },
  };
}

/** `/plan`: the words are read on the page, to check there, so Enter saves nothing. */
function planDay(deps: CommandDeps, words: string): CommandPlan {
  if (words.length > MAX_PLAN_CHARS) {
    const message = `Say it in ${MAX_PLAN_CHARS} characters or fewer`;
    return { kind: 'error', code: 'plan_nothing_found', message };
  }
  return {
    kind: 'run',
    label: words ? 'Make a plan from this, then check it before it is saved' : 'Open Plan my day',
    async run() {
      await deps.openPlan(words);
      return { message: 'Opened Plan my day', undo: null };
    },
  };
}

/** The plan for a known command and its text. */
export function planFor(
  deps: CommandDeps,
  command: CommandName,
  text: string,
  openTasks: readonly Task[],
): CommandPlan {
  if (isSharedCommand(command)) return planSharedCommand(deps, command, text, openTasks);
  switch (command) {
    case 'open':
      return planOpen(openDeps(deps), text);
    case 'today':
    case 'tasks':
    case 'people':
    case 'search':
    case 'trends':
      return planPage(openDeps(deps), command, text);
    case 'settings': {
      const tab = settingsTabFor(text);
      if (tab === 'unknown') {
        const ids = SETTINGS_TABS.map((item) => item.id).join(', ');
        return {
          kind: 'error',
          code: 'command_no_match',
          message: `No Settings tab called “${text}”. Try: ${ids}`,
        };
      }
      const label = tab ? SETTINGS_TABS.find((item) => item.id === tab)?.label : null;
      const where = label ? `Settings → ${label}` : 'Settings';
      return {
        kind: 'run',
        label: `Open ${where}`,
        async run() {
          await deps.openSettings(tab);
          return { message: `Opened ${where}`, undo: null };
        },
      };
    }
    case 'teach':
      return planTeach(deps, text);
    case 'plan':
      return planDay(deps, text);
    case 'lock':
      return {
        kind: 'run',
        label: 'Lock Avchetan now',
        run: async () => ({ message: await lockNow(deps), undo: null }),
      };
    case 'unlock':
      return {
        kind: 'run',
        label: 'Unlock with Windows Hello',
        async run() {
          const status = await deps.lock.status();
          if (!status.enabled) return { message: LOCK_OFF, undo: null };
          if (!status.locked) return { message: 'Avchetan is already unlocked', undo: null };
          return { message: UNLOCK_MESSAGES[await deps.lock.unlock()], undo: null };
        },
      };
  }
}

/** What Enter does for parsed text. */
export function planCommand(
  deps: CommandDeps,
  parsed: ParsedCommand,
  openTasks: readonly Task[],
  recipes: readonly Recipe[] = [],
): CommandPlan {
  const taught = findTaught(parsed, recipes);
  if (taught) {
    const taughtDeps = { ...deps, open: openDeps(deps), lockNow: () => lockNow(deps) };
    return planTaught(taughtDeps, taught, parsed.text, openTasks);
  }
  if (parsed.command) return planFor(deps, parsed.command, parsed.text, openTasks);
  if (!parsed.input) return { kind: 'hint', text: 'Type a command' };
  // `/setting appearance`: words that name a page open it; anything else is for the AI.
  return planPageWords(openDeps(deps), parsed.input) ?? { kind: 'ask_ai', input: parsed.input };
}

/** Runs a confirmed AI reading's plan, then learns from it. */
export async function confirmReading(
  store: ClientStore,
  input: string,
  reading: CommandReading,
  run: () => Promise<CommandOutcome>,
): Promise<CommandOutcome & { alias: string | null }> {
  const outcome = await run();
  const { alias } = await learnFromReading(store, input, reading);
  return { ...outcome, alias };
}
