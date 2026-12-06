import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';

/**
 * The network address a request came from, or `undefined` for a request with no socket: the
 * server's own device calls `app.fetch` in-process (ADR-0021), and Hono's `getConnInfo` throws
 * on such a request, which once failed every sync of that device.
 */
export function socketAddress(c: Context): string | undefined {
  const env: unknown = c.env;
  if (!env || typeof env !== 'object') return undefined;
  if (!('incoming' in env) && !('server' in env)) return undefined;
  return getConnInfo(c).remote.address;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Whether a request came from the server's own machine. */
export const isLoopback = (address: string | undefined) => !!address && LOOPBACK.has(address);

/**
 * The key one sender's requests are counted under: an IPv4 address as it is, an IPv6 address by
 * its /64, since one home or host usually gets a whole /64 and could otherwise use a new address
 * for each request (Day 16 security review).
 */
export function addressGroup(address: string): string {
  const plain = address.startsWith('::ffff:') ? address.slice(7) : address;
  if (!plain.includes(':')) return plain;
  const [head = '', tail = ''] = plain.split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const groups = plain.includes('::')
    ? [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back]
    : front;
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || '0', 16).toString(16))
    .join(':')}::/64`;
}
