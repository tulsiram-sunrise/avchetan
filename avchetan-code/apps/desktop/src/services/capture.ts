import { buildCaptureInput, captureEntry, type DockClipboard } from '@avchetan/core';
import type { ClientStore, RawLog } from '@avchetan/db/sqlite';
import { createLogger, systemTimeZone, toAppError } from '@avchetan/shared';
import { createCaptureTimings } from './capture-timings';
import { captureOptions, type DockWindow } from './window-context';

const log = createLogger('capture');

export type CaptureServiceDeps = {
  store: ClientStore;
  /** High-resolution timer for measuring, not for persisted values. */
  perfNow?: () => number;
  timeZone?: () => string;
  /**
   * The background work after a capture (organizing, sync): started once the row is committed,
   * never awaited, so capture can't wait on the network (CLAUDE.md rule 1).
   */
  afterCapture?: () => Promise<unknown> | undefined;
};

/**
 * The desktop capture path: one local transaction, nothing awaited on the network
 * (CLAUDE.md rule 1). Extraction and sync pick the row up later.
 */
export function createCaptureService(deps: CaptureServiceDeps) {
  const perfNow = deps.perfNow ?? (() => performance.now());
  const timeZone = deps.timeZone ?? systemTimeZone;
  const timings = createCaptureTimings();

  return {
    /**
     * `window`: the window it was typed over, with the rules that matched (window-context.md).
     * `clipboard`: text attached with clipboard snap (clipboard-snap.md).
     * `spoken`: some of the text was dictated (voice-capture.md).
     * `plain`: a normal entry even when the text is a shortcut (teach-avchetan.md §2), as
     * dictated text and text with a copy attached always are.
     */
    async capture(
      text: string,
      window: DockWindow | null = null,
      clipboard: DockClipboard | null = null,
      spoken = false,
      plain = false,
    ): Promise<RawLog> {
      const started = perfNow();
      const input = buildCaptureInput(text, {
        source: spoken ? 'desktop_voice' : 'desktop_text',
        capturedTz: timeZone(),
        ...captureOptions(window, clipboard),
      });
      const { store } = deps;
      const rawLog =
        plain || spoken || clipboard?.kind === 'attached'
          ? await store.write((tx) => store.repos.rawLogs.capture(tx, input))
          : await captureEntry(store, input);
      const durationMs = perfNow() - started;
      timings.record(durationMs);
      startAfterCapture(deps.afterCapture);
      log.debug('capture committed', {
        id: rawLog.id,
        clipboardBytes:
          clipboard?.kind === 'attached' ? new TextEncoder().encode(clipboard.text).length : 0,
        durationMs: Math.round(durationMs * 100) / 100,
        p95Ms: Math.round(timings.p95() * 100) / 100,
        samples: timings.count(),
      });
      return rawLog;
    },
    timings,
  };
}

function startAfterCapture(work: CaptureServiceDeps['afterCapture']): void {
  try {
    work?.()?.catch((error: unknown) =>
      log.warn('background work after capture failed', { code: toAppError(error).code }),
    );
  } catch (error) {
    log.warn('background work after capture failed', { code: toAppError(error).code });
  }
}

export type CaptureService = ReturnType<typeof createCaptureService>;
