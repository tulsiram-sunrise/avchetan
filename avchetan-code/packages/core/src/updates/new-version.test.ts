import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  checkForNewVersion,
  hideNewVersion,
  isNewerVersion,
  LATEST_RELEASE_URL,
  loadNewVersion,
  setNewVersionCheck,
} from './new-version';

const INSTALLED = '0.10.0';
const DAY = '2026-12-27';
const NEXT_DAY = '2026-12-28';

function github(tag: string) {
  return vi.fn<HttpFetch>(async () => Response.json({ tag_name: tag, name: 'made up' }));
}

describe('isNewerVersion', () => {
  it.each([
    ['0.10.1', '0.10.0', true],
    ['0.10.0', '0.9.1', true],
    ['1.0.0', '0.99.99', true],
    ['0.10.0', '0.10.0', false],
    ['0.9.9', '0.10.0', false],
    ['0.99.0', '1.0.0', false],
    ['0.11.0-beta.1', '0.10.0', false],
    ['', '0.10.0', false],
    ['0.10.1', 'unknown', false],
  ])('%s over %s: %s', (candidate, installed, newer) => {
    expect(isNewerVersion(candidate, installed)).toBe(newer);
  });
});

describe('checking for a new version', () => {
  it('finds a newer release and links to its page', async () => {
    const { store } = await openTestStore();
    expect(await checkForNewVersion({ store, fetch: github('v0.10.1'), today: DAY })).toBe(true);
    expect(await loadNewVersion(store, INSTALLED)).toEqual({
      version: '0.10.1',
      url: 'https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.10.1',
      hidden: false,
    });
  });

  it('says nothing about this device or its version', async () => {
    const { store } = await openTestStore();
    const fetch = github('v0.10.1');
    await checkForNewVersion({ store, fetch, today: DAY });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(LATEST_RELEASE_URL);
    expect(init?.method).toBeUndefined();
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({
      accept: 'application/vnd.github+json',
      'user-agent': 'Avchetan',
    });
  });

  it('asks once a day', async () => {
    const { store } = await openTestStore();
    const fetch = github('v0.10.0');
    await checkForNewVersion({ store, fetch, today: DAY });
    expect(await checkForNewVersion({ store, fetch, today: DAY })).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    await checkForNewVersion({ store, fetch, today: NEXT_DAY });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each<[string, HttpFetch]>([
    ['offline', async () => Promise.reject(new TypeError('fetch failed'))],
    ['refused', async () => new Response('{}', { status: 403 })],
    ['not a release', async () => Response.json({ message: 'made up' })],
    ['not JSON', async () => new Response('<html>')],
    ['not a version', github('nightly')],
  ])('keeps what it knew when the check fails (%s), and waits a day', async (_name, failing) => {
    const { store } = await openTestStore();
    await checkForNewVersion({ store, fetch: github('v0.10.1'), today: DAY });
    expect(await checkForNewVersion({ store, fetch: failing, today: NEXT_DAY })).toBe(true);
    expect((await loadNewVersion(store, INSTALLED))?.version).toBe('0.10.1');
    expect(await checkForNewVersion({ store, fetch: failing, today: NEXT_DAY })).toBe(false);
  });

  it('asks nothing and says nothing while the setting is off', async () => {
    const { store } = await openTestStore();
    await checkForNewVersion({ store, fetch: github('v0.10.1'), today: DAY });
    await setNewVersionCheck(store, false);
    const fetch = github('v0.10.2');
    expect(await checkForNewVersion({ store, fetch, today: NEXT_DAY })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await loadNewVersion(store, INSTALLED)).toBeNull();
  });

  it('says nothing once the new version is installed', async () => {
    const { store } = await openTestStore();
    await checkForNewVersion({ store, fetch: github('v0.10.1'), today: DAY });
    expect(await loadNewVersion(store, '0.10.1')).toBeNull();
  });

  it('stays hidden after Not now until the next version', async () => {
    const { store } = await openTestStore();
    await checkForNewVersion({ store, fetch: github('v0.10.1'), today: DAY });
    await hideNewVersion(store, '0.10.1');
    expect((await loadNewVersion(store, INSTALLED))?.hidden).toBe(true);
    await checkForNewVersion({ store, fetch: github('v0.10.2'), today: NEXT_DAY });
    expect(await loadNewVersion(store, INSTALLED)).toMatchObject({
      version: '0.10.2',
      hidden: false,
    });
  });
});
