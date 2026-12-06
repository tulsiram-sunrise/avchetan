import { describe, expect, it } from 'vitest';
import { newRecoveryKey, recoveryRecipientOf } from '../recovery/recovery-key';
import {
  newTransferKey,
  openRecoveryKey,
  recoveryRecipientSchema,
  sealedRecoveryKeySchema,
  sealRecoveryKey,
  transferKeySchema,
} from './recovery-transfer';

const SERVER = '0192a000-0000-7000-8000-0000000000aa';
const OTHER = '0192a000-0000-7000-8000-0000000000bb';
const SECRET = Uint8Array.from({ length: 32 }, (_, index) => index);

describe('the recovery key sealed for a new device', () => {
  it('opens with the transfer key from the QR, for the same hub', () => {
    const transfer = newTransferKey();
    const sealed = sealRecoveryKey(SECRET, transfer, SERVER);

    expect(transferKeySchema.safeParse(transfer).success).toBe(true);
    expect(sealedRecoveryKeySchema.safeParse(sealed).success).toBe(true);
    expect(openRecoveryKey(sealed, transfer, SERVER)).toEqual(SECRET);
  });

  it('is new each time, so two codes never carry the same bytes', () => {
    const transfer = newTransferKey();

    expect(sealRecoveryKey(SECRET, transfer, SERVER)).not.toBe(
      sealRecoveryKey(SECRET, transfer, SERVER),
    );
  });

  it('opens with nothing else: another transfer key, another hub, a changed byte', () => {
    const transfer = newTransferKey();
    const sealed = sealRecoveryKey(SECRET, transfer, SERVER);
    const changed = `${sealed.slice(0, 40)}${sealed[40] === 'A' ? 'B' : 'A'}${sealed.slice(41)}`;

    expect(openRecoveryKey(sealed, newTransferKey(), SERVER)).toBeNull();
    expect(openRecoveryKey(sealed, transfer, OTHER)).toBeNull();
    expect(openRecoveryKey(changed, transfer, SERVER)).toBeNull();
    expect(openRecoveryKey(sealed.slice(1), transfer, SERVER)).toBeNull();
    expect(openRecoveryKey(sealed, 'short', SERVER)).toBeNull();
  });
});

describe('the recovery recipient (Day 16 security review)', () => {
  it('is checked down to its checksum, so a damaged one is never kept', () => {
    const recipient = recoveryRecipientOf(newRecoveryKey());
    expect(recoveryRecipientSchema.safeParse(recipient).success).toBe(true);

    const last = recipient.at(-1) === 'q' ? 'p' : 'q';
    const damaged = `${recipient.slice(0, -1)}${last}`;
    expect(recoveryRecipientSchema.safeParse(damaged).success).toBe(false);
  });
});
