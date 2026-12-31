import { buildCaptureInput, captureEntry } from '@avchetan/core';
import type { ClientStore, RawLog } from '@avchetan/db/sqlite';
import { appTimeZone } from './time-zone';

/**
 * Where an entry came from on the phone: the in-app box, the home-screen widget, dictation, or a
 * share from another app.
 */
export type MobileSource = 'mobile_text' | 'mobile_widget' | 'mobile_voice' | 'mobile_share';

/**
 * The source the capture screen saves with. Dictation wins (some of the words were spoken), then
 * how the screen was opened: `?from=widget` or `?from=share`.
 */
export function captureSource(opened: {
  spoken: boolean;
  from?: string | undefined;
}): MobileSource {
  if (opened.spoken) return 'mobile_voice';
  if (opened.from === 'widget') return 'mobile_widget';
  if (opened.from === 'share') return 'mobile_share';
  return 'mobile_text';
}

/**
 * Whether an entry from here can be a capture shortcut: typed ones only. A stray word is more
 * likely in dictated or shared text (docs/product/teach-avchetan.md §2).
 */
export function usesShortcuts(source: MobileSource): boolean {
  return source === 'mobile_text' || source === 'mobile_widget';
}

/**
 * The Android capture path: one local transaction, nothing awaited on the network
 * (CLAUDE.md rule 1). Extraction and sync pick the row up later.
 */
export function createCaptureService(store: ClientStore, timeZone = appTimeZone) {
  return {
    /** `plain`: a normal entry even when the text is a shortcut. */
    capture(text: string, source: MobileSource = 'mobile_text', plain = false): Promise<RawLog> {
      const input = buildCaptureInput(text, { source, capturedTz: timeZone() });
      if (usesShortcuts(source) && !plain) return captureEntry(store, input);
      return store.write((tx) => store.repos.rawLogs.capture(tx, input));
    },
  };
}

export type CaptureService = ReturnType<typeof createCaptureService>;
