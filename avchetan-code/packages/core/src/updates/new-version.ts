import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { createLogger, type HttpFetch, type LocalDate, toAppError } from '@avchetan/shared';
import { z } from 'zod';

const log = createLogger('updates');

/**
 * Where the latest release is described. The PC lets the app reach this one address and nothing
 * else on that host (apps/desktop/src-tauri/src/allow_list.rs): keep the two in step.
 */
export const LATEST_RELEASE_URL =
  'https://api.github.com/repos/tulsiram-sunrise/avchetan/releases/latest';
const RELEASE_PAGE = 'https://github.com/tulsiram-sunrise/avchetan/releases/tag';
const TIMEOUT_MS = 15_000;

/** **Check for new versions** (docs/product/phone-screen-time.md §7), kept per device. */
export const NEW_VERSION_CHECK_SETTING = defineSetting('updates.check', z.boolean(), true);
/** The day of the last request, whether or not it worked: at most one a day. */
const CHECKED_ON = defineSetting('updates.checkedOn', z.string(), '');
/** The newest version heard of, as `0.10.1`. */
const LATEST = defineSetting('updates.latest', z.string(), '');
/** The version **Not now** was pressed for. */
const HIDDEN = defineSetting('updates.hidden', z.string(), '');

const releaseSchema = z.object({ tag_name: z.string() });

type Version = readonly [number, number, number];

/** `v0.10.1` or `0.10.1`; anything else (a test build, a renamed tag) is not a version to offer. */
function parseVersion(text: string): Version | null {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isNewerVersion(candidate: string, installed: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(installed);
  if (!a || !b) return false;
  return a[0] - b[0] > 0 || (a[0] === b[0] && (a[1] - b[1] || a[2] - b[2]) > 0);
}

async function fetchLatestVersion(fetch: HttpFetch): Promise<string | null> {
  const response = await fetch(LATEST_RELEASE_URL, {
    // GitHub refuses a request without a user agent; no version or device in it. The PC's webview
    // drops this one, so Rust adds it (src-tauri/src/request_headers.rs).
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Avchetan' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    log.info('new version check refused', { status: response.status });
    return null;
  }
  const version = parseVersion(releaseSchema.parse(await response.json()).tag_name);
  return version ? version.join('.') : null;
}

/**
 * Asks GitHub for the latest version, once a day and only while the setting is on. A failed check
 * says nothing and waits for the next day. Returns whether it asked.
 */
export async function checkForNewVersion(deps: {
  store: ClientStore;
  fetch: HttpFetch;
  today: LocalDate;
}): Promise<boolean> {
  const { store, fetch, today } = deps;
  if (!(await NEW_VERSION_CHECK_SETTING.load(store.db))) return false;
  if ((await CHECKED_ON.load(store.db)) === today) return false;
  // Saved first, so a check that fails or is cut short isn't repeated the same day.
  await store.write((tx) => CHECKED_ON.save(tx, today, store.clock.now()));
  try {
    const latest = await fetchLatestVersion(fetch);
    if (latest) await store.write((tx) => LATEST.save(tx, latest, store.clock.now()));
  } catch (error) {
    log.info('new version check failed', { code: toAppError(error).code });
  }
  return true;
}

export type NewVersion = {
  version: string;
  /** Its page on GitHub, with the files to download. */
  url: string;
  /** **Not now** was pressed for it: Today says nothing, About still does. */
  hidden: boolean;
};

/** The version newer than the `installed` one, if one was heard of and the setting is on. */
export async function loadNewVersion(
  store: ClientStore,
  installed: string,
): Promise<NewVersion | null> {
  if (!(await NEW_VERSION_CHECK_SETTING.load(store.db))) return null;
  const version = await LATEST.load(store.db);
  if (!isNewerVersion(version, installed)) return null;
  const hidden = (await HIDDEN.load(store.db)) === version;
  return { version, url: `${RELEASE_PAGE}/v${version}`, hidden };
}

/** **Not now**: hides the line on Today until the next version. */
export async function hideNewVersion(store: ClientStore, version: string): Promise<void> {
  await store.write((tx) => HIDDEN.save(tx, version, store.clock.now()));
}

export async function setNewVersionCheck(store: ClientStore, on: boolean): Promise<void> {
  await store.write((tx) => NEW_VERSION_CHECK_SETTING.save(tx, on, store.clock.now()));
}
