import { type HttpFetch, NativeError } from '@avchetan/shared';
import { z } from 'zod';

/**
 * Tauri's `invoke`, with the raw-body form: the body goes as bytes and the request's details in
 * a header (src-tauri/src/commands/http.rs).
 */
export type RawInvoke = (
  command: string,
  args?: Record<string, unknown> | Uint8Array,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

const META_HEADER = 'x-avchetan-fetch';

const headSchema = z.object({
  status: z.int().min(100).max(599),
  statusText: z.string(),
  url: z.string(),
  headers: z.array(z.tuple([z.string(), z.string()])),
});

const commandErrorSchema = z.object({ code: z.string(), message: z.string() });

/** Statuses whose reply has no body; `Response` refuses one. */
const NO_BODY = new Set([101, 103, 204, 205, 304]);

/**
 * A refused address keeps its code, so it reaches the sync status and its troubleshooting
 * section; any other failure is a plain error, which `withStandardFailures` turns into the
 * `TypeError` a failed `fetch` throws.
 */
function toFetchError(error: unknown): Error {
  const parsed = commandErrorSchema.safeParse(error);
  if (parsed.success && parsed.data.code === 'address_not_allowed') {
    return new NativeError(parsed.data.code, parsed.data.message);
  }
  return new Error(parsed.success ? parsed.data.message : 'request failed');
}

/**
 * `fetch` through Rust, which checks every address against the ones this PC saved (security
 * spec §7) and sends no `Origin`. With `allowForNow`, for screens that reach an address before
 * it is saved (pairing, testing an AI service), Rust allows that address for a while.
 */
export function createNativeFetch(
  invoke: RawInvoke,
  options: { allowForNow?: boolean } = {},
): HttpFetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const signal = init?.signal ?? undefined;
    // Unique per window; Rust keys replies by window and id.
    const id = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
    const body = new Uint8Array(await request.arrayBuffer());
    // An abort while the body was read would otherwise go unseen.
    signal?.throwIfAborted();
    const meta = {
      id,
      method: request.method,
      url: request.url,
      headers: [...request.headers.entries()],
      allowForNow: options.allowForNow === true,
    };

    const cancel = () => {
      invoke('http_cancel', { id }).catch(() => undefined);
    };
    const aborted = new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    aborted.catch(() => undefined);
    signal?.addEventListener('abort', cancel, { once: true });

    let raw: unknown;
    try {
      raw = await Promise.race([
        invoke('http_fetch', body, { headers: { [META_HEADER]: JSON.stringify(meta) } }),
        aborted,
      ]);
    } catch (error) {
      signal?.removeEventListener('abort', cancel);
      if (signal?.aborted) throw signal.reason;
      throw toFetchError(error);
    }
    const head = headSchema.parse(raw);

    const nullBody = NO_BODY.has(head.status) || request.method === 'HEAD';
    const stream = nullBody
      ? null
      : new ReadableStream<Uint8Array>({
          async pull(controller) {
            let piece: Uint8Array;
            try {
              piece = new Uint8Array((await invoke('http_read_body', { id })) as ArrayBuffer);
            } catch (error) {
              signal?.removeEventListener('abort', cancel);
              controller.error(signal?.aborted ? signal.reason : toFetchError(error));
              return;
            }
            const ended = piece.at(-1) === 1;
            const chunk = piece.subarray(0, piece.length - 1);
            if (chunk.length > 0) controller.enqueue(chunk);
            if (ended) {
              signal?.removeEventListener('abort', cancel);
              controller.close();
            }
          },
          cancel,
        });
    if (nullBody) cancel();
    const response = new Response(stream, {
      status: head.status,
      statusText: head.statusText,
      headers: head.headers,
    });
    // `Response` can't be given its address; readers such as the AI SDK may look at it.
    Object.defineProperty(response, 'url', { value: head.url });
    return response;
  };
}
