import { expect, it } from 'vitest';
import { hubDataLine } from './data-state';

it('writes the lines the desktop app reads', () => {
  // The same lines are read in src-tauri/src/commands/hub/encryption.rs.
  expect(hubDataLine({ kind: 'encrypting' })).toBe('avchetan-hub data encrypting');
  expect(hubDataLine({ kind: 'failed', code: 'hub_encrypt_no_space', neededMb: 512 })).toBe(
    'avchetan-hub data failed hub_encrypt_no_space 512',
  );
  expect(hubDataLine({ kind: 'failed', code: 'hub_encrypt_failed' })).toBe(
    'avchetan-hub data failed hub_encrypt_failed',
  );
});
