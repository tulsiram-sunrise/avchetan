/** The protocol's own HTTP headers (docs/architecture/sync-protocol.md). */
export const HEADERS = {
  device: 'X-Avchetan-Device',
  protocol: 'X-Avchetan-Protocol',
  requestId: 'X-Request-Id',
  /** When the device sealed the request (ADR-0035), from `clock.now()`. */
  sentAt: 'X-Avchetan-Sent-At',
  /** Only on `/v2/pair`: the key the device asks the hub to keep, which seals that request. */
  deviceKey: 'X-Avchetan-Device-Key',
} as const;
