import {
  type ColorMode,
  type Density,
  paletteFor,
  THEME_IDS,
  THEMES,
  type ThemeId,
} from '@avchetan/shared';
import { useColorScheme } from '../queries/appearance';

/**
 * The theme, light-or-dark and density radios, in Settings → Appearance and in setup's Choose a look
 * (docs/product/new-look.md §1, §4).
 */

const MODES: { value: ColorMode; label: string }[] = [
  { value: 'system', label: 'System (follow Windows)' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const DENSITY_LABELS: { value: Density; label: string }[] = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
];

/** Three dots of a theme's own colours: its page, its panels and its accent. */
function Swatch({ id }: { id: ThemeId }) {
  const palette = paletteFor(THEMES[id], useColorScheme());
  return (
    <span aria-hidden="true" className="flex gap-0.5">
      {[palette.surface, palette.surfaceRaised, palette.accent].map((color) => (
        <span
          key={color}
          className="size-3.5 rounded-full border border-line"
          style={{ background: color }}
        />
      ))}
    </span>
  );
}

export function ThemeRadios(props: {
  shown: ThemeId | undefined;
  disabled: boolean;
  onChoose: (theme: ThemeId) => void;
}) {
  return THEME_IDS.map((id) => (
    <label key={id} className="flex items-center gap-3 text-sm">
      <input
        type="radio"
        name="theme"
        value={id}
        checked={props.shown === id}
        disabled={props.disabled}
        onChange={() => props.onChoose(id)}
      />
      <Swatch id={id} />
      <span>
        <span className="font-medium">{THEMES[id].name}</span>
        <span className="text-ink-muted"> · {THEMES[id].tagline}</span>
      </span>
    </label>
  ));
}

export function ModeRadios(props: {
  mode: ColorMode | undefined;
  disabled: boolean;
  onChoose: (mode: ColorMode) => void;
}) {
  return MODES.map((mode) => (
    <label key={mode.value} className="flex items-center gap-2 text-sm">
      <input
        type="radio"
        name="color-mode"
        value={mode.value}
        checked={props.mode === mode.value}
        disabled={props.disabled}
        onChange={() => props.onChoose(mode.value)}
      />
      {mode.label}
    </label>
  ));
}

export function DensityRadios(props: {
  density: Density | undefined;
  disabled: boolean;
  onChoose: (density: Density) => void;
}) {
  return DENSITY_LABELS.map((density) => (
    <label key={density.value} className="flex items-center gap-2 text-sm">
      <input
        type="radio"
        name="density"
        value={density.value}
        checked={props.density === density.value}
        disabled={props.disabled}
        onChange={() => props.onChoose(density.value)}
      />
      {density.label}
    </label>
  ));
}
