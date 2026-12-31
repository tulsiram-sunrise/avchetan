/** How a hub's own data is kept, for the desktop app that runs it. */
export type HubDataState =
  | { kind: 'encrypting' }
  | { kind: 'encrypted' }
  /** Readable until there is a recovery key. */
  | { kind: 'needs_recovery_key' }
  /** Readable, and a recovery key was made since: the next start encrypts it. */
  | { kind: 'ready' }
  /** Still readable: encrypting it failed. */
  | { kind: 'failed'; code: string; neededMb?: number };

/**
 * One line on stdout, read by the desktop app (`data_line` in
 * src-tauri/src/commands/hub/encryption.rs): the state, then a failure's code and the space needed.
 */
export function hubDataLine(state: HubDataState): string {
  const details = state.kind === 'failed' ? [state.code, state.neededMb] : [];
  return ['avchetan-hub data', state.kind, ...details.filter((each) => each !== undefined)].join(
    ' ',
  );
}
