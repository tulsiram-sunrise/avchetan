/**
 * Every pairing of colours a page uses, and whether it reads (WCAG AA). The theme test holds the
 * six themes to it, and Appearance → Colours warns with it (docs/product/new-look.md §6).
 */
import { contrastRatio, flatten, type Rgb } from './contrast';
import type { Palette } from './schema';

const TEXT = 4.5; // WCAG AA, body text
const CONTROL = 3; // WCAG AA, large text and the edges of controls

/** The colours you can set yourself (§6); the rest are worked out from them. */
export type OwnRole = 'accent' | 'surface' | 'surfaceRaised' | 'ink' | 'inkMuted' | 'chart';

export type Readability = {
  /** Stable, for tests and keys: `ink-on-card`. */
  id: string;
  /** What to say under the colour: *Text on this accent is hard to read.* */
  message: string;
  /** The colours you set that this pairing depends on, so the warning shows under them. */
  roles: OwnRole[];
  ratio: number;
  needed: number;
};

const MESSAGES: Record<string, string> = {
  'ink-on-page': 'Text is hard to read on the background.',
  'ink-on-card': 'Text is hard to read on panels.',
  'ink-on-inset': 'Text is hard to read in boxes on panels.',
  'ink-on-selected': 'Text is hard to read on a selected row.',
  'muted-on-page': 'Muted text is hard to read on the background.',
  'muted-on-card': 'Muted text is hard to read on panels.',
  'accent-on-page': 'The accent is hard to read on the background.',
  'accent-on-card': 'The accent is hard to read on panels.',
  'accent-on-selected': 'The accent is hard to read on a selected row.',
  'danger-on-card': 'Errors are hard to read on panels.',
  'warn-on-card': 'Warnings are hard to read on panels.',
  'ok-on-card': 'Done marks are hard to read on panels.',
  'label-on-danger': 'Text on Delete buttons is hard to read.',
  'label-on-accent': 'Text on this accent is hard to read.',
  'accent-control-on-page': 'The accent is hard to see on the background.',
  'ink-on-tile': 'Text is hard to read on a coloured tile.',
  'muted-on-tile': 'Muted text is hard to read on a coloured tile.',
};

type Pair = [id: string, roles: OwnRole[], front: string, back: Rgb, needed?: number];

/** Every pairing, with each colour laid over what is behind it. */
export function readability(p: Palette): Readability[] {
  const page = flatten(p.surface);
  const card = flatten(p.surfaceRaised, p.surface);
  const inset = flatten(p.surfaceSubtle, p.surfaceRaised, p.surface);
  const selected = flatten(p.accentSoft, p.surfaceRaised, p.surface);
  const pairs: Pair[] = [
    ['ink-on-page', ['ink', 'surface'], p.ink, page],
    ['ink-on-card', ['ink', 'surfaceRaised'], p.ink, card],
    ['ink-on-inset', ['ink', 'surfaceRaised'], p.ink, inset],
    ['ink-on-selected', ['ink', 'accent'], p.ink, selected],
    ['muted-on-page', ['inkMuted', 'surface'], p.inkMuted, page],
    ['muted-on-card', ['inkMuted', 'surfaceRaised'], p.inkMuted, card],
    ['accent-on-page', ['accent', 'surface'], p.accent, page],
    ['accent-on-card', ['accent', 'surfaceRaised'], p.accent, card],
    ['accent-on-selected', ['accent'], p.accent, selected],
    ['danger-on-card', ['surfaceRaised'], p.danger, card],
    ['warn-on-card', ['surfaceRaised'], p.warn, card],
    ['ok-on-card', ['surfaceRaised'], p.ok, card],
    ['label-on-danger', [], p.onDanger, flatten(p.danger)],
    ['label-on-accent', ['accent'], p.onAccent, flatten(p.accent)],
    ['accent-control-on-page', ['accent', 'surface'], p.accent, page, CONTROL],
    ...(p.tiles ?? []).flatMap((tile, i): Pair[] => [
      [`ink-on-tile-${i + 1}`, ['ink'], p.ink, flatten(tile)],
      [`muted-on-tile-${i + 1}`, ['inkMuted'], p.inkMuted, flatten(tile)],
    ]),
  ];
  return pairs.map(([id, roles, front, back, needed = TEXT]) => ({
    id,
    message: MESSAGES[id.replace(/-\d+$/, '')] ?? '',
    roles,
    ratio: contrastRatio(flatten(front), back),
    needed,
  }));
}

/** The pairings that don't read: empty when everything does. */
export function hardToRead(p: Palette): Readability[] {
  return readability(p).filter((pair) => pair.ratio < pair.needed);
}
