import { openTestStore, writeRawSetting } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import {
  loadSeeThrough,
  PANEL_OPACITY,
  panelBackground,
  panelStyle,
  saveSeeThrough,
} from './see-through';

describe('capture box see-through', () => {
  it('is medium until chosen, then keeps the choice', async () => {
    const { store } = await openTestStore();
    expect(await loadSeeThrough(store)).toBe('medium');
    await saveSeeThrough(store, 'strong');
    expect(await loadSeeThrough(store)).toBe('strong');
  });

  it('falls back to medium for a value it does not know', async () => {
    const { store } = await openTestStore();
    await writeRawSetting(store, 'dock.seeThrough', 'frosted');
    expect(await loadSeeThrough(store)).toBe('medium');
  });

  it('keeps text readable: 60% at least, or Glass with a halo behind the text', () => {
    const { glass, ...others } = PANEL_OPACITY;
    expect(Math.min(...Object.values(others))).toBe(60);
    expect(glass).toBeLessThan(60);
    expect(panelStyle('glass').textShadow).toContain('var(--color-surface)');
    expect(panelStyle('medium')).toEqual({ background: panelBackground('medium') });
    expect(panelBackground('medium')).toBe(
      'color-mix(in oklab, var(--color-surface) 75%, transparent)',
    );
  });
});
