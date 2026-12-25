import { readFileSync } from 'node:fs';
import { THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { themeVariables } from './services/appearance';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

/** The `--name: value;` pairs of one block of the stylesheet. */
function declared(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]),
  );
}

describe('styles.css first paint', () => {
  const light = declared(css.slice(css.indexOf('@theme'), css.indexOf('@media')));
  const dark = declared(css.slice(css.indexOf('@media'), css.indexOf('color-scheme: light dark')));

  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)(
    "matches Classic's %s colours and shapes, so nothing changes when the app takes over",
    (scheme, values) => {
      const expected = themeVariables(THEMES.classic, scheme);
      for (const [name, value] of Object.entries(values)) {
        if (name.startsWith('--font-')) continue;
        expect(value.toLowerCase(), name).toBe(expected[name]?.toLowerCase());
      }
      expect(Object.keys(values).filter((name) => name.startsWith('--color-')).length).toBe(20);
    },
  );
});

describe('styles.css for Windows settings', () => {
  it("stops every animation and transition while Windows' animation effects are off", () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/transition-duration:\s*0s !important/);
    expect(block).toMatch(/animation-duration:\s*0s !important/);
  });

  it('keeps colour samples and marks the chosen page in high contrast', () => {
    const block = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(block).toContain('forced-color-adjust: none');
    expect(block).toMatch(/\[aria-current="page"\][\s\S]*outline: 2px solid Highlight/);
  });
});
