import { type FilterChoice, NO_FILTERS } from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import { useEffect, useState } from 'react';
import { LockScreen } from '../lock-screen';
import { emitAppEvent, type MainView } from '../native/events';
import { useRecoveryState } from '../queries/recovery-key';
import { saveSettingsTab } from '../services/settings-tabs';
import { useAppEvent, useRefreshAfterWrites } from '../use-app-event';
import { isHidden, useLockStatus } from '../use-lock';
import { CategoriesPage } from './categories-page';
import { CheckPage } from './check-page';
import { DaysPage } from './days-page';
import { FollowMaterial } from './follow-material';
import { CommandPalette } from './frame/command-palette';
import { MainFrame } from './frame/main-frame';
import type { PaletteItem } from './frame/palette-items';
import { isTyping } from './keys';
import { KeysSheet } from './keys-sheet';
import { PeoplePage } from './people-page';
import { PlanDayPage } from './plan-day-page';
import { ProjectsPage } from './projects-page';
import { RecoveryKeyScreen } from './recovery-key';
import { ReviewPage } from './review-page';
import { RoutinesPage } from './routines-page';
import { ScreenTimePage } from './screen-time-page';
import { SearchPage } from './search-page';
import { SettingsPage } from './settings-page';
import { SetupPage } from './setup-page';
import { TagsPage } from './tags-page';
import { TasksPage } from './tasks-page';
import { TrendsPage } from './trends-page';
import { UndoProvider } from './undo-bar';
import { usePageCounts } from './use-page-counts';

const log = createLogger('main');

/** Where a page was asked to open: a day with one entry in view, a person, a tag or a project. */
type Target = {
  day: string | null;
  entryId: string | null;
  personId: string | null;
  tagPath: string | null;
  projectId: string | null;
  /** *Plan my day* opens with what is left placed again. */
  replan: boolean;
};

const NO_TARGET: Target = {
  day: null,
  entryId: null,
  personId: null,
  tagPath: null,
  projectId: null,
  replan: false,
};

/** The full window. Hidden (not closed) when the user closes it. */
export function MainApp(props: {
  initialView: MainView;
  initialDay?: string | null;
  /** `/find words` in the capture box opened this window on Search. */
  initialSearch?: string;
  /** What `/plan` in the capture box opened this window to plan; empty for nothing typed. */
  initialPlan?: string | null;
}) {
  const [view, setView] = useState<MainView>(props.initialView);
  const [target, setTarget] = useState<Target>({ ...NO_TARGET, day: props.initialDay ?? null });
  /** `/plan`'s words until the page takes them: the window may be locked. */
  const [planWords, setPlanWords] = useState(props.initialPlan ?? null);
  const [searchText, setSearchText] = useState(props.initialSearch ?? '');
  const [searchChoice, setSearchChoice] = useState<FilterChoice>(NO_FILTERS);
  const [searchFocus, setSearchFocus] = useState(0);
  const [keysOpen, setKeysOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Counts clicks on Days in the sidebar: each opens today, even when Days is already showing.
  const [daysVisit, setDaysVisit] = useState(0);
  useRefreshAfterWrites();
  useAppEvent('main:navigate', (payload) => {
    setView(payload.view);
    if (payload.day) setTarget({ ...NO_TARGET, day: payload.day });
    if (payload.view === 'plan-day') {
      // Opened from elsewhere, it starts on today unless the words name a day.
      if (view !== 'plan-day') setTarget(NO_TARGET);
      setPlanWords(payload.text ?? null);
    }
    if (payload.view === 'search' && payload.text) {
      setSearchText(payload.text);
      setSearchFocus((n) => n + 1);
    }
  });
  const lock = useLockStatus();
  const hidden = isHidden(lock);
  const recovery = useRecoveryState();
  usePageCounts(view, hidden);

  useEffect(() => {
    if (hidden) return;
    const onKey = (event: KeyboardEvent) => {
      // Ctrl+F works even from a field: it's the browser's own find key.
      const plainCtrl = event.ctrlKey && !event.altKey && !event.shiftKey;
      if (plainCtrl && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setKeysOpen(false);
        setPaletteOpen(false);
        setView('search');
        setSearchFocus((n) => n + 1);
        return;
      }
      // Ctrl+K: the search and page palette (docs/product/new-look.md §2).
      if (plainCtrl && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setKeysOpen(false);
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key === '?' && !event.ctrlKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault();
        setKeysOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hidden]);

  // Locked: no page is rendered at all, so nothing written before sits behind the lock screen.
  if (hidden) return <LockScreen ready={lock.configured} />;
  // A key this PC just made is shown once, before anything else (ADR-0036); not mid-setup.
  if (recovery.data === 'show_once' && view !== 'setup') return <RecoveryKeyScreen />;

  const openTag = (tagPath: string) => {
    setTarget((t) => ({ ...t, tagPath }));
    setView('tags');
  };
  /**
   * A menu opens its page's own start, not a person or entry from search: Today opens today,
   * not the day a search or notification last opened.
   */
  const openSection = (next: MainView) => {
    setTarget(NO_TARGET);
    if (next === 'timeline') setDaysVisit((n) => n + 1);
    setView(next);
  };
  const pick = (item: PaletteItem) => {
    setPaletteOpen(false);
    if (item.kind === 'page') openSection(item.view);
    else if (item.kind === 'settings') {
      saveSettingsTab(item.tab);
      setView('settings');
      void emitAppEvent('main:navigate', { view: 'settings', tab: item.tab }).catch(() =>
        log.warn('could not open a settings tab'),
      );
    } else {
      setSearchText(item.text);
      setView('search');
      setSearchFocus((n) => n + 1);
    }
  };
  const openDay = (day: string) => {
    setTarget((t) => ({ ...t, day, entryId: null }));
    setView('timeline');
  };

  const page = (() => {
    switch (view) {
      case 'timeline':
        return (
          <DaysPage
            key={daysVisit}
            requestedDay={target.day}
            requestedEntry={target.entryId}
            onOpenTag={openTag}
            onPlan={(day, replan) => {
              setTarget({ ...NO_TARGET, day, replan });
              setView('plan-day');
            }}
          />
        );
      case 'search':
        return (
          <SearchPage
            text={searchText}
            onText={setSearchText}
            choice={searchChoice}
            onChoice={setSearchChoice}
            focusSignal={searchFocus}
            onOpenEntry={(day, entryId) => {
              setTarget({ ...NO_TARGET, day, entryId });
              setView('timeline');
            }}
            onOpenTasks={() => setView('tasks')}
            onOpenPerson={(personId) => {
              setTarget((t) => ({ ...t, personId }));
              setView('people');
            }}
          />
        );
      case 'tasks':
        return <TasksPage />;
      case 'routines':
        return <RoutinesPage />;
      case 'people':
        return <PeoplePage requestedPerson={target.personId} />;
      case 'review':
        return <ReviewPage />;
      case 'screen-time':
        return <ScreenTimePage />;
      case 'trends':
        return (
          <TrendsPage
            onOpenEntry={(day, entryId) => {
              setTarget({ ...NO_TARGET, day, entryId });
              setView('timeline');
            }}
          />
        );
      case 'categories':
        return <CategoriesPage />;
      case 'tags':
        return <TagsPage requestedTag={target.tagPath} onOpenDay={openDay} />;
      case 'projects':
        return (
          <ProjectsPage
            requestedProject={target.projectId}
            onOpenTag={openTag}
            onOpenDay={openDay}
          />
        );
      case 'settings':
        return <SettingsPage />;
      case 'setup':
        return <SetupPage onDone={() => setView('timeline')} />;
      case 'check':
        return <CheckPage />;
      case 'plan-day':
        return (
          <PlanDayPage
            requestedDay={target.day}
            replan={target.replan}
            words={planWords}
            onWordsTaken={() => setPlanWords(null)}
            onDone={openDay}
            onScheduleSaved={() => setView('routines')}
          />
        );
    }
  })();

  return (
    <UndoProvider>
      <FollowMaterial />
      <MainFrame
        view={view}
        onOpen={openSection}
        onPalette={() => setPaletteOpen(true)}
        onKeys={() => setKeysOpen(true)}
      >
        {page}
      </MainFrame>
      {paletteOpen ? <CommandPalette onPick={pick} onClose={() => setPaletteOpen(false)} /> : null}
      {keysOpen ? <KeysSheet onClose={() => setKeysOpen(false)} /> : null}
    </UndoProvider>
  );
}
