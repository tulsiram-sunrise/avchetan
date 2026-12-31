import { create } from 'zustand';

/** What's typed in the capture sheet, kept if the sheet is swiped away. */
export const useDraft = create<{ text: string; setText: (text: string) => void }>((set) => ({
  text: '',
  setText: (text) => set({ text }),
}));

/**
 * Empties the box after a command ran, unless something else was typed since: a sync or a brief
 * takes a while, and new words must never be lost. True when it was emptied.
 */
export function clearDraftIf(ranOn: string): boolean {
  if (useDraft.getState().text !== ranOn) return false;
  useDraft.setState({ text: '' });
  return true;
}
