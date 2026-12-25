import { shownTheme } from '@avchetan/core';
import {
  type ColorMode,
  defaultLayout,
  LAYOUT_IDS,
  type LayoutId,
  paletteFor,
  THEME_IDS,
  THEMES,
  type ThemeId,
  toAppError,
} from '@avchetan/shared';
import { HelpLink } from '../help-link';
import { useAppearance, useColorScheme, useSaveDeviceAppearance } from '../queries/appearance';
import { useAction } from '../queries/organize';
import { LAYOUT_LABELS } from './frame/navigation';

const MODES: { value: ColorMode; label: string }[] = [
  { value: 'system', label: 'System (follow Windows)' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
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

/** Settings → Appearance (docs/product/new-look.md §1). */
export function AppearanceSetting() {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceAppearance();
  const setSynced = useAction('appearance.setTheme');
  const data = appearance.data;
  const shown = data ? shownTheme(data).id : undefined;
  const ownHere = data?.ownTheme != null;
  const busy = !appearance.isSuccess || saveDevice.isPending || setSynced.isPending;

  const chooseTheme = (theme: ThemeId) =>
    ownHere ? saveDevice.mutate({ ownTheme: theme }) : setSynced.mutate({ theme });
  const error = saveDevice.error ?? setSynced.error;

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-medium">Theme</legend>
        <p className="text-sm text-ink-muted">
          {ownHere
            ? 'This PC keeps its own theme. Your other devices keep theirs.'
            : 'Your other devices change to the theme you pick here.'}
        </p>
        {THEME_IDS.map((id) => (
          <label key={id} className="flex items-center gap-3 text-sm">
            <input
              type="radio"
              name="theme"
              value={id}
              checked={shown === id}
              disabled={busy}
              onChange={() => chooseTheme(id)}
            />
            <Swatch id={id} />
            <span>
              <span className="font-medium">{THEMES[id].name}</span>
              <span className="text-ink-muted"> · {THEMES[id].tagline}</span>
            </span>
          </label>
        ))}
        <label className="flex items-center gap-2 pt-1 text-sm">
          <input
            type="checkbox"
            checked={ownHere}
            disabled={busy}
            onChange={(event) =>
              saveDevice.mutate({ ownTheme: event.target.checked ? (shown ?? null) : null })
            }
          />
          Use a different theme on this PC
        </label>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-medium">Layout</legend>
        <p className="text-sm text-ink-muted">How the menus sit around the page. This PC only.</p>
        {([null, ...LAYOUT_IDS] as const).map((layout: LayoutId | null) => (
          <label key={layout ?? 'theme'} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="layout"
              value={layout ?? 'theme'}
              checked={data !== undefined && data.layout === layout}
              disabled={busy}
              onChange={() => saveDevice.mutate({ layout })}
            />
            {layout
              ? LAYOUT_LABELS[layout]
              : `The theme's own${shown ? ` (${LAYOUT_LABELS[defaultLayout(THEMES[shown], 'pc')]})` : ''}`}
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-medium">Light or dark</legend>
        <p className="text-sm text-ink-muted">This PC only.</p>
        {MODES.map((mode) => (
          <label key={mode.value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="color-mode"
              value={mode.value}
              checked={data?.mode === mode.value}
              disabled={busy}
              onChange={() => saveDevice.mutate({ mode: mode.value })}
            />
            {mode.label}
          </label>
        ))}
      </fieldset>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(error).code} />
        </p>
      ) : null}
    </>
  );
}
