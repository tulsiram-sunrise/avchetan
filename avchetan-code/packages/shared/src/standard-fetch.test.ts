import { describe, expect, it } from 'vitest';
import { NativeError } from './errors';
import { withStandardFailures } from './standard-fetch';

const failingWith = (error: unknown) => async () => {
  throw error;
};

describe('withStandardFailures', () => {
  it('passes responses through', async () => {
    const response = new Response('ok');
    const fetch = withStandardFailures(async () => response);

    await expect(fetch('http://test.invalid')).resolves.toBe(response);
  });

  it('keeps an address the PC refuses to reach as itself', async () => {
    const refused = new NativeError('address_not_allowed', 'not saved');
    const fetch = withStandardFailures(failingWith(refused));

    await expect(fetch('https://elsewhere.example')).rejects.toBe(refused);
  });

  it('reports a connection failure the way standard fetch does', async () => {
    const cause = new Error('Failed to connect');
    const fetch = withStandardFailures(failingWith(cause));

    const failure = await fetch('http://test.invalid').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TypeError);
    expect(failure).toMatchObject({ message: 'fetch failed', cause });
  });

  it('wraps a bare string, as the Tauri HTTP plugin rejects with, in an error', async () => {
    const fetch = withStandardFailures(failingWith('error sending request'));

    const failure = await fetch('http://test.invalid').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TypeError);
    expect(failure).toMatchObject({
      message: 'fetch failed',
      cause: { message: 'error sending request' },
    });
  });

  it('reports the Tauri HTTP plugin cancelling an aborted request as an abort', async () => {
    const fetch = withStandardFailures(failingWith(new Error('Request cancelled')));
    const controller = new AbortController();
    controller.abort();

    await expect(fetch('http://test.invalid', { signal: controller.signal })).rejects.toMatchObject(
      { name: 'AbortError' },
    );
  });

  it('reports an abort as one, so a timeout stays a timeout', async () => {
    // What expo/fetch really throws: a plain error, with nothing naming it an abort.
    const fetch = withStandardFailures(failingWith(new Error('fetch failed: canceled')));
    const controller = new AbortController();
    controller.abort();

    await expect(fetch('http://test.invalid', { signal: controller.signal })).rejects.toMatchObject(
      { name: 'AbortError' },
    );
  });

  it('still reports a connection failure when a signal was passed but not aborted', async () => {
    const fetch = withStandardFailures(failingWith(new Error('Failed to connect')));
    const { signal } = new AbortController();

    await expect(fetch('http://test.invalid', { signal })).rejects.toBeInstanceOf(TypeError);
  });
});
