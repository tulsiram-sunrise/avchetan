import { NativeError } from '@avchetan/shared';
import { describe, expect, it, vi } from 'vitest';
import { createNativeFetch, type RawInvoke } from './http';

const encode = (text: string) => new TextEncoder().encode(text);

/** A reply body as Rust sends it: each piece, then a byte saying whether it was the last. */
function piece(text: string, last: boolean): ArrayBuffer {
  const bytes = encode(text);
  const out = new Uint8Array(bytes.length + 1);
  out.set(bytes);
  out[bytes.length] = last ? 1 : 0;
  return out.buffer;
}

function fakeRust(pieces: ArrayBuffer[], head: Partial<Record<string, unknown>> = {}) {
  const calls: { command: string; args: unknown; meta?: Record<string, unknown> }[] = [];
  const invoke: RawInvoke = vi.fn(async (command, args, options) => {
    const meta = options?.headers['x-avchetan-fetch'];
    calls.push({ command, args, ...(meta ? { meta: JSON.parse(meta) } : {}) });
    if (command === 'http_fetch') {
      return { status: 200, statusText: 'OK', url: 'http://h/x', headers: [], ...head };
    }
    if (command === 'http_read_body') return pieces.shift() ?? piece('', true);
    return undefined;
  });
  return { invoke, calls };
}

describe('createNativeFetch', () => {
  it('sends the body raw and the rest in one header, and reads the reply as it comes', async () => {
    const rust = fakeRust([piece('{"a":', false), piece('1}', true)], {
      headers: [['content-type', 'application/json']],
    });

    const response = await createNativeFetch(rust.invoke)('http://192.168.1.20:8787/v2/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"q":1}',
    });

    const sent = rust.calls[0];
    expect(sent?.command).toBe('http_fetch');
    expect(new TextDecoder().decode(sent?.args as Uint8Array)).toBe('{"q":1}');
    expect(sent?.meta).toMatchObject({
      method: 'POST',
      url: 'http://192.168.1.20:8787/v2/x',
      headers: [['content-type', 'application/json']],
      allowForNow: false,
    });
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.url).toBe('http://h/x');
    expect(await response.json()).toEqual({ a: 1 });
  });

  it('asks Rust to allow the address for now when made for that', async () => {
    const rust = fakeRust([]);

    await createNativeFetch(rust.invoke, { allowForNow: true })('http://10.0.0.5:8787/v2/health');

    expect(rust.calls[0]?.meta).toMatchObject({ allowForNow: true });
  });

  it('keeps the code of a refused address, and makes other failures plain errors', async () => {
    const refusing: RawInvoke = async () => {
      throw { code: 'address_not_allowed', message: 'not saved' };
    };
    const failing: RawInvoke = async () => {
      throw { code: 'http_failed', message: 'could not connect' };
    };

    const refused = await createNativeFetch(refusing)('https://elsewhere.example/').catch(
      (e: unknown) => e,
    );
    const failed = await createNativeFetch(failing)('http://10.0.0.5:8787/').catch(
      (e: unknown) => e,
    );

    expect(refused).toBeInstanceOf(NativeError);
    expect((refused as NativeError).code).toBe('address_not_allowed');
    expect(failed).not.toBeInstanceOf(NativeError);
    expect((failed as Error).message).toBe('could not connect');
  });

  it('gives up at once when aborted, and tells Rust', async () => {
    const calls: string[] = [];
    let sent: () => void = () => undefined;
    const sending = new Promise<void>((resolve) => {
      sent = resolve;
    });
    const never: RawInvoke = async (command) => {
      calls.push(command);
      if (command !== 'http_fetch') return undefined;
      sent();
      return new Promise(() => undefined);
    };
    const controller = new AbortController();

    const pending = createNativeFetch(never)('http://10.0.0.5:8787/', {
      signal: controller.signal,
    });
    await sending;
    controller.abort(new DOMException('stop', 'AbortError'));

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toContain('http_cancel');
  });

  it('gives a reply without a body none, and lets Rust drop it', async () => {
    const rust = fakeRust([], { status: 204, statusText: 'No Content' });

    const response = await createNativeFetch(rust.invoke)('http://10.0.0.5:8787/v2/x');

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(rust.calls.map(({ command }) => command)).toEqual(['http_fetch', 'http_cancel']);
  });
});
