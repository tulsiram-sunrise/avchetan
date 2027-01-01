import { bootstrap } from '../bootstrap';
import { mainViewSchema } from '../native/events';
import { MainApp } from './main-app';
import { TeachRequestProvider } from './teach-request';

declare global {
  interface Window {
    /** Set by src-tauri/src/windows.rs when it creates this window. */
    __AVCHETAN_INITIAL_VIEW__?: string;
    /** A day to open in Days (a brief notification); checked there as YYYY-MM-DD. */
    __AVCHETAN_INITIAL_DAY__?: string;
    /** Words `/find` in the capture box opened this window to search for, `/teach`'s wish or `/plan`'s words. */
    __AVCHETAN_INITIAL_SEARCH__?: string;
  }
}

const requested = mainViewSchema.safeParse(window.__AVCHETAN_INITIAL_VIEW__);
const initialView = requested.success ? requested.data : 'timeline';

const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(window.__AVCHETAN_INITIAL_DAY__ ?? '')
  ? (window.__AVCHETAN_INITIAL_DAY__ ?? null)
  : null;

const words =
  typeof window.__AVCHETAN_INITIAL_SEARCH__ === 'string'
    ? window.__AVCHETAN_INITIAL_SEARCH__.slice(0, 500)
    : null;
const initialSearch = initialView === 'search' ? (words ?? '') : '';
const initialWish = initialView === 'settings' ? words : null;
const initialPlan = initialView === 'plan-day' ? words : null;

void bootstrap(() => (
  <TeachRequestProvider initial={initialWish}>
    <MainApp
      initialView={initialView}
      initialDay={initialDay}
      initialSearch={initialSearch}
      initialPlan={initialPlan}
    />
  </TeachRequestProvider>
));
