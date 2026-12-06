import { describe, expect, it } from 'vitest';
import { FakeHub, type OpenedRequest, plainJson } from '../testing';
import { deviceSession, newKeyPair, type SessionKeys } from './envelope';
import { openSealedReply, readSealedEvents, sendSealed } from './sealed-http';

const SERVER = '0192a000-0000-7000-8000-0000000000aa';
const DEVICE = '0192a000-0000-7000-8000-000000000001';

/** A device paired with `hub`, and the request it just sent, as the hub opened it. */
async function sent(hub: FakeHub): Promise<{ keys: SessionKeys; request: OpenedRequest }> {
  const keyPair = newKeyPair();
  hub.trust(DEVICE, keyPair.publicKey);
  const keys = deviceSession(keyPair.secretKey, hub.keyPair.publicKey, {
    serverId: SERVER,
    deviceId: DEVICE,
  }) as SessionKeys;
  let request: OpenedRequest | null = null;
  await sendSealed(
    async (input, init) => {
      request = hub.open(new URL(String(input)), init);
      return plainJson(200, {});
    },
    'https://hub.test',
    keys,
    DEVICE,
    {
      route: '/ask',
      body: { question: 'What did I do?' },
      sentAt: '2026-10-26T10:00:00.000Z',
      requestId: crypto.randomUUID(),
    },
  );
  if (!request) throw new Error('the hub could not open it');
  return { keys, request };
}

const eventsOf = async (response: Response, keys: SessionKeys, requestId: string) => {
  const events: unknown[] = [];
  for await (const event of readSealedEvents(response.body as ReadableStream, keys, requestId)) {
    events.push(event);
  }
  return events;
};

describe('sealed HTTP (ADR-0035)', () => {
  it('sends only the sealed body, to /v2 and the route, with the query inside', async () => {
    const hub = new FakeHub(SERVER);
    const { request } = await sent(hub);

    expect(request).toMatchObject({ route: '/ask', body: { question: 'What did I do?' } });
  });

  it('opens a sealed answer, and takes a plain one only as a refusal', async () => {
    const hub = new FakeHub(SERVER);
    const { keys, request } = await sent(hub);

    const sealed = await openSealedReply(
      hub.reply(request, 200, { ok: 1 }),
      keys,
      request.requestId,
    );
    expect(sealed).toEqual({ status: 200, ok: true, body: { ok: 1 } });

    const refusal = await openSealedReply(plainJson(401, { error: 'x' }), keys, request.requestId);
    expect(refusal).toMatchObject({ status: 401, ok: false });

    // Someone between the device and the hub can't make up a success.
    await expect(
      openSealedReply(plainJson(200, { results: [] }), keys, request.requestId),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('refuses an answer sealed for another request', async () => {
    const hub = new FakeHub(SERVER);
    const { keys, request } = await sent(hub);

    await expect(
      openSealedReply(hub.reply(request, 200, {}), keys, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('reads a stream to its final frame, and fails one cut short or reordered', async () => {
    const hub = new FakeHub(SERVER);
    const { keys, request } = await sent(hub);
    const events = [{ type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' }, { type: 'done' }];

    expect(await eventsOf(hub.stream(request, events), keys, request.requestId)).toEqual(events);
    await expect(
      eventsOf(hub.stream(request, events, true), keys, request.requestId),
    ).rejects.toMatchObject({ code: 'bad_response' });

    const frames = (await hub.stream(request, events).text()).split('\n\n').filter(Boolean);
    const swapped = [frames[1], frames[0], frames[2]].join('\n\n');
    await expect(
      eventsOf(new Response(`${swapped}\n\n`), keys, request.requestId),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('a plain refusal (Day 16 security review)', () => {
  it('is believed only for codes a hub sends before it knows the device', async () => {
    const hub = new FakeHub(SERVER);
    const { keys, request } = await sent(hub);
    const plain = (code: string) =>
      openSealedReply(plainJson(401, { error: { code, message: 'x' } }), keys, request.requestId);

    expect((await plain('unauthorized')).body).toMatchObject({ error: { code: 'unauthorized' } });
    // Only the hub, sealed, can say these; unsealed, someone in between said them.
    for (const code of ['device_removed', 'clock_skew', 'pair_again']) {
      expect((await plain(code)).body).toMatchObject({ error: { code: 'bad_response' } });
    }
  });
});
