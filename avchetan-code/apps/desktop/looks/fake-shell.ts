/**
 * Runs in the page before the app: stands in for Tauri's bridge, sending every command to the
 * test (`__looksNative`, made-up-day.ts) and opening the main window on Today.
 */
export function fakeShell() {
  const page = window as unknown as Record<string, unknown> & {
    __looksNative: (command: string, args: unknown) => Promise<unknown>;
  };
  page.__AVCHETAN_INITIAL_VIEW__ = 'timeline';
  page.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  page.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { windowLabel: 'main', label: 'main' },
    },
    transformCallback(callback?: (result: unknown) => void, once = false) {
      const id = Math.floor(Math.random() * 2 ** 31);
      page[`_${id}`] = (result: unknown) => {
        if (once) delete page[`_${id}`];
        callback?.(result);
      };
      return id;
    },
    unregisterCallback(id: number) {
      delete page[`_${id}`];
    },
    invoke(command: string, args?: unknown) {
      if (command.startsWith('plugin:')) return Promise.resolve(null);
      return page.__looksNative(command, args ?? {});
    },
    convertFileSrc: (path: string) => path,
  };
}
