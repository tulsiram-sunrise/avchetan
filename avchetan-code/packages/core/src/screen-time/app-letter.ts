import { appKey } from './sessions';

/**
 * What stands for an app with no icon yet (docs/product/phone-screen-time.md §5): a coloured
 * circle with its first letter. The colour comes from the app, so it never changes; all of them
 * are dark enough for a white letter, and stand out on every theme's pages, light and dark.
 */
export const APP_LETTER_INK = '#ffffff';
export const APP_LETTER_COLOURS = [
  '#b42318',
  '#b54708',
  '#4d7c0f',
  '#047857',
  '#0e7490',
  '#1d4ed8',
  '#6d28d9',
  '#be185d',
] as const;

export function appLetter(app: string, name: string): { letter: string; colour: string } {
  let sum = 0;
  for (const char of appKey(app)) sum = (sum * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0] ?? '?';
  return {
    letter: letter.toUpperCase(),
    colour: APP_LETTER_COLOURS[sum % APP_LETTER_COLOURS.length] ?? APP_LETTER_COLOURS[0],
  };
}
