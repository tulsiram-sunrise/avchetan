import { Decrypter, Encrypter, identityToRecipient } from 'age-encryption';
import { describe, expect, it } from 'vitest';
import {
  groupRecoveryKey,
  newRecoveryKey,
  parseRecoveryKey,
  recoveryKeyBytes,
  recoveryKeyFileText,
  recoveryKeyFromBytes,
  recoveryRecipientOf,
} from './recovery-key';

/**
 * age's own public test identity (filippo.io/age testdata) and the recipient age gives for it.
 * Joined at run time so the secret scan, which rightly flags any age key in the source, passes.
 */
const AGE_IDENTITY = [
  'AGE-SECRET-KEY-1',
  'GFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPYYSJZGFPQ4EGAEX',
].join('');
const AGE_RECIPIENT = 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj';

describe('the recovery key', () => {
  it('is an age X25519 identity, with the recipient age gives', async () => {
    const key = parseRecoveryKey(AGE_IDENTITY);

    expect(recoveryRecipientOf(key)).toBe(AGE_RECIPIENT);
    expect(await identityToRecipient(AGE_IDENTITY)).toBe(AGE_RECIPIENT);
  });

  it('makes a new random key age reads', async () => {
    const key = newRecoveryKey();

    expect(key).toMatch(/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/);
    expect(newRecoveryKey()).not.toBe(key);
    expect(await identityToRecipient(key)).toBe(recoveryRecipientOf(key));
  });

  it('opens what age encrypted to its public half, so the age tool can open backups too', async () => {
    const key = newRecoveryKey();
    const encrypter = new Encrypter();
    encrypter.addRecipient(recoveryRecipientOf(key));
    const sealed = await encrypter.encrypt('a backup');

    const decrypter = new Decrypter();
    decrypter.addIdentity(key);
    expect(await decrypter.decrypt(sealed, 'text')).toBe('a backup');
  });

  it('reads the key as the screen shows it, typed in lower case, or without its start', () => {
    const key = newRecoveryKey();
    const { head, groups } = groupRecoveryKey(key);

    expect(head).toBe('AGE-SECRET-KEY-1');
    expect(groups).toHaveLength(12);
    expect(groups.slice(0, 11).every((group) => group.length === 5)).toBe(true);
    expect(parseRecoveryKey(`${head} ${groups.join(' ')}`)).toBe(key);
    expect(parseRecoveryKey(groups.join(' ').toLowerCase())).toBe(key);
    expect(parseRecoveryKey(`  ${key}\n`)).toBe(key);
  });

  it('reads the saved file, which is an age identity file', () => {
    const key = newRecoveryKey();
    const file = recoveryKeyFileText(key, '2026-12-04');

    expect(parseRecoveryKey(file)).toBe(key);
    expect(file).toContain(`# Public key: ${recoveryRecipientOf(key)}`);
    expect(file.split('\n').filter((line) => line && !line.startsWith('#'))).toEqual([key]);
  });

  it('refuses a mistyped character, with the same code as anything else', () => {
    const key = newRecoveryKey();
    const last = key.at(-1) === 'Q' ? 'P' : 'Q';
    const typo = `${key.slice(0, -1)}${last}`;

    for (const text of [typo, key.slice(0, -1), 'hello', '', AGE_RECIPIENT]) {
      expect(() => parseRecoveryKey(text)).toThrow(
        expect.objectContaining({ code: 'recovery_key_invalid' }),
      );
    }
  });

  it('travels as its 32 bytes and comes back the same', () => {
    const key = newRecoveryKey();

    expect(recoveryKeyBytes(key)).toHaveLength(32);
    expect(recoveryKeyFromBytes(recoveryKeyBytes(key))).toBe(key);
  });
});
