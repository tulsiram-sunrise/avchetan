import { expect, it } from 'vitest';
import { clearDraftIf, useDraft } from './draft';

it('empties the box after a command, and keeps words typed while it ran', () => {
  useDraft.getState().setText('/leaving');
  expect(clearDraftIf('/leaving')).toBe(true);
  expect(useDraft.getState().text).toBe('');

  useDraft.getState().setText('Call the plumber');
  expect(clearDraftIf('/leaving')).toBe(false);
  expect(useDraft.getState().text).toBe('Call the plumber');
});
