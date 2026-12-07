import { describe, expect, it } from 'vitest';
import { phonesOf } from './hub-checklist';

const device = (name: string, platform: string, paired: boolean) => ({ name, platform, paired });

describe('phonesOf', () => {
  it("doesn't count a phone from v0.5 as paired (found on the v0.6.0 test build)", () => {
    const pc = device('Windows PC', 'windows', true);
    const oldPhone = device('Old phone', 'android', false);
    const newPhone = device('New phone', 'android', true);

    expect(phonesOf([pc, oldPhone, newPhone])).toEqual({
      phones: [newPhone],
      notPaired: [oldPhone],
    });
    expect(phonesOf([pc])).toEqual({ phones: [], notPaired: [] });
  });
});
