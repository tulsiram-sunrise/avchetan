/**
 * Expo names a closed picker `ERR_PICKER_CANCELLED`, from its PickerCancelledException. A
 * shrunk release build may rename that class, so its message counts too.
 */
export function isPickerClosed(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return (
    code === 'ERR_PICKER_CANCELLED' ||
    (typeof message === 'string' && message.includes('picker was cancelled'))
  );
}
