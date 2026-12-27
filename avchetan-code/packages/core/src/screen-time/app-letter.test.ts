import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { contrastRatio, flatten } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { appIconOf, appIconsQuery } from '../queries/screen-time';
import { APP_LETTER_COLOURS, APP_LETTER_INK, appLetter } from './app-letter';

describe('appLetter', () => {
  it('is the first letter or number of the name, always in the same colour', () => {
    expect(appLetter('Code.exe', 'visual Studio Code').letter).toBe('V');
    expect(appLetter('x.exe', '(7-Zip)').letter).toBe('7');
    expect(appLetter('hi', 'हिंदी').letter).toBe('ह');
    expect(appLetter('x.exe', '—').letter).toBe('?');
    expect(appLetter('CODE.exe', 'A').colour).toBe(appLetter('code.exe', 'B').colour);
  });

  it('can be read on every colour', () => {
    for (const colour of APP_LETTER_COLOURS) {
      expect(contrastRatio(flatten(APP_LETTER_INK), flatten(colour))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('appIconsQuery', () => {
  it('gives each app’s icon as a data URI, whatever the case of its name', async () => {
    const { store } = await openTestStore();
    await store.write((tx) => store.repos.appIcons.save(tx, 'Code.exe', testIconPng('a')));
    const icons = await appIconsQuery(store).queryFn();
    expect(appIconOf(icons, 'code.EXE')).toBe(`data:image/png;base64,${testIconPng('a')}`);
    expect(appIconOf(icons, 'constructor')).toBeUndefined();
  });
});
