import { openTestStore } from '@avchetan/db/testing';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { createHubClient } from './hub-client';
import { MAX_SEARCH_RESULTS } from './protocol';
import { FakeHub, pairTestDevice, plainJson } from './testing';

const HUB = 'http://127.0.0.1:8787';
const SERVER = '0192a000-0000-7000-8000-0000000000aa';
const FAKE = new FakeHub(SERVER);
const ENTRY = '0192a000-0000-7000-8000-0000000000bb';

/** A hub that proves itself and finds one entry for any search; records each search sent. */
function fakeHub() {
  const sent: unknown[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v2/health') return plainJson(200, FAKE.health(url));
    const opened = FAKE.open(url, init);
    if (!opened)
      return plainJson(401, { error: { code: 'unauthorized', message: 'x', requestId: 'r' } });
    sent.push(opened.body);
    const result = { rawLogId: ENTRY, score: 0.9, capturedAt: '2026-10-26T10:00:00.000Z' };
    return FAKE.reply(opened, 200, { results: [{ ...result, snippet: '' }] });
  };
  return Object.assign(fetch, { sent });
}

async function setup() {
  const { store } = await openTestStore();
  const secrets = new MemorySecretStore();
  const fetch = fakeHub();
  return { store, secrets, fetch, hub: createHubClient({ store, secrets, fetch }) };
}

describe('createHubClient', () => {
  it('is set up once a hub address is saved', async () => {
    const { store, secrets, hub } = await setup();
    await expect(hub.isSetUp()).resolves.toBe(false);

    await pairTestDevice(store, secrets, FAKE, { urls: [HUB] });

    await expect(hub.isSetUp()).resolves.toBe(true);
  });

  it('searches with the most results a search may ask for, dates only when given', async () => {
    const { store, secrets, fetch, hub } = await setup();
    await pairTestDevice(store, secrets, FAKE, { urls: [HUB] });

    const found = await hub.search({ query: 'knee' });
    await hub.search({ query: 'knee', from: '2026-10-01T00:00:00.000Z', to: undefined });

    expect(found?.map((result) => result.rawLogId)).toEqual([ENTRY]);
    expect(fetch.sent).toEqual([
      { query: 'knee', limit: MAX_SEARCH_RESULTS },
      { query: 'knee', limit: MAX_SEARCH_RESULTS, from: '2026-10-01T00:00:00.000Z' },
    ]);
  });

  it('finds nothing, without throwing, when no hub is set up', async () => {
    const { hub } = await setup();

    await expect(hub.search({ query: 'knee' })).resolves.toBeNull();
  });
});
