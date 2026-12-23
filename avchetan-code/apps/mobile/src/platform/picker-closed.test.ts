import { describe, expect, it } from 'vitest';
import { isPickerClosed } from './picker-closed';

describe('isPickerClosed', () => {
  it('tells closing the picker from a failure', () => {
    expect(isPickerClosed({ code: 'ERR_PICKER_CANCELLED', message: 'x' })).toBe(true);
    expect(
      isPickerClosed(
        Object.assign(new Error('The file picker was cancelled by the user'), { code: 'ERR_A' }),
      ),
    ).toBe(true);
    expect(isPickerClosed(new Error('No activity to handle the intent'))).toBe(false);
    expect(isPickerClosed(null)).toBe(false);
  });
});
