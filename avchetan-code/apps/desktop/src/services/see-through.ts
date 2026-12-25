import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { z } from 'zod';

/**
 * How much of Windows' blurred backdrop shows through the capture box: how opaque the panel
 * drawn over it is. Steps, not a slider: below 60% text over a bright window is hard to read
 * (docs/product/capture-box-redesign.md#3-the-new-look), so Glass (v0.9.1, asked for after test
 * build 1) gives the text a soft halo in the panel's colour and the panel a light edge.
 */
export const seeThroughSchema = z.enum(['solid', 'light', 'medium', 'strong', 'glass']);
export type SeeThrough = z.infer<typeof seeThroughSchema>;
export const DEFAULT_SEE_THROUGH: SeeThrough = 'medium';
export const SEE_THROUGH = defineSetting('dock.seeThrough', seeThroughSchema, DEFAULT_SEE_THROUGH);

/** Percent of the surface colour drawn over the backdrop. */
export const PANEL_OPACITY: Record<SeeThrough, number> = {
  solid: 100,
  light: 85,
  medium: 75,
  strong: 60,
  glass: 30,
};

export const SEE_THROUGH_OPTIONS: { value: SeeThrough; label: string }[] = [
  { value: 'solid', label: 'Solid: nothing shows through' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium (default)' },
  { value: 'strong', label: 'Strong: best on a dark background' },
  { value: 'glass', label: 'Glass: the most see-through, like a sheet of acrylic' },
];

export async function loadSeeThrough(store: ClientStore): Promise<SeeThrough> {
  return SEE_THROUGH.load(store.db);
}

export async function saveSeeThrough(store: ClientStore, seeThrough: SeeThrough): Promise<void> {
  await store.write((tx) => SEE_THROUGH.save(tx, seeThrough, store.clock.now()));
}

/** The panel's background over the backdrop, as a CSS colour. */
export function panelBackground(seeThrough: SeeThrough): string {
  return `color-mix(in oklab, var(--color-surface) ${PANEL_OPACITY[seeThrough]}%, transparent)`;
}

/** The panel's style over Windows' backdrop: Glass adds the light edge and the text's halo. */
export function panelStyle(seeThrough: SeeThrough): Record<string, string> {
  const background = panelBackground(seeThrough);
  if (seeThrough !== 'glass') return { background };
  return {
    background,
    boxShadow: 'inset 0 0 0 1px color-mix(in oklab, white 45%, transparent)',
    textShadow: '0 0 6px var(--color-surface), 0 0 2px var(--color-surface)',
  };
}
