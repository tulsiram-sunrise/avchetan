import { z } from 'zod';

/**
 * What an app's icon may be (ADR-0041), checked by the repository when written and by sync when
 * received: a 48 × 48 px PNG of at most 8 KB, as base64.
 */

export const APP_ICON_PX = 48;
export const MAX_APP_ICON_BYTES = 8 * 1024;

/**
 * The first 24 bytes of every 48 × 48 PNG (the signature, then the header's length, name, width
 * and height), which are exactly 32 characters of base64. So the size is checked without decoding.
 */
export const APP_ICON_PNG_START = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAw';

const base64Bytes = (text: string) =>
  (text.length / 4) * 3 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);

export const appIconPngSchema = z
  .base64()
  .refine((png) => png.startsWith(APP_ICON_PNG_START), 'Expected a 48 × 48 px PNG')
  .refine((png) => base64Bytes(png) <= MAX_APP_ICON_BYTES, 'Icon too big');
