import { getRandomValues } from 'expo-crypto';
import { ReadableStream, TransformStream, WritableStream } from 'web-streams-polyfill';

/** Hermes has no Web Crypto, and `uuid` needs it for `newId()`. */
const scope = globalThis as { crypto?: Partial<Crypto> };
scope.crypto ??= {};
scope.crypto.getRandomValues ??= getRandomValues as Crypto['getRandomValues'];

/**
 * Hermes has no web streams, and the `age-encryption` package (encrypted backups, ADR-0036)
 * reads and writes through them. Native ones win if a later Hermes has them.
 */
const streams = globalThis as {
  ReadableStream?: unknown;
  TransformStream?: unknown;
  WritableStream?: unknown;
};
streams.ReadableStream ??= ReadableStream;
streams.TransformStream ??= TransformStream;
streams.WritableStream ??= WritableStream;
