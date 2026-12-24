// @vitest-environment happy-dom
import { THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { applyTheme, themeVariables } from './appearance';

describe('themeVariables', () => {
  it("gives every colour role and font from the theme's palette", () => {
    const vars = themeVariables(THEMES.journal, 'dark');
    expect(vars['--color-surface']).toBe(THEMES.journal.dark.surface);
    expect(vars['--color-on-accent']).toBe(THEMES.journal.dark.onAccent);
    expect(vars['--font-heading']).toContain('Literata Variable');
    expect(vars['--font-text']).toContain('Inter Variable');
  });

  it("uses Windows' own font for Mica on the PC, with its heading cut", () => {
    const vars = themeVariables(THEMES.mica, 'light');
    expect(vars['--font-text']).toContain('Segoe UI Variable Text');
    expect(vars['--font-heading']).toContain('Segoe UI Variable Display');
  });

  it("fills colours a theme doesn't have from its own panels", () => {
    const vars = themeVariables(THEMES.calm, 'light');
    expect(vars['--color-tile-1']).toBe(THEMES.calm.light.surfaceRaised);
    expect(themeVariables(THEMES.bento, 'light')['--color-tile-1']).toBe('#D9F99D');
  });
});

describe('applyTheme', () => {
  it('sets the variables, light or dark and the theme name on the element', () => {
    const root = document.createElement('html');
    applyTheme(root, THEMES.focus, 'dark');
    expect(root.style.getPropertyValue('--color-accent')).toBe(THEMES.focus.dark.accent);
    expect(root.style.colorScheme).toBe('dark');
    expect(root.dataset.theme).toBe('focus');
  });
});
