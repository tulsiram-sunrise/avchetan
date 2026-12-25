import { shownColours, shownPalette, shownTheme, withThemeColours } from '@avchetan/core';
import {
  type ColorScheme,
  flatten,
  hardToRead,
  isEmptyPalette,
  makeDarkFromLight,
  OWN_COLOUR_ROLES,
  type OwnColourRole,
  type OwnColours,
  type OwnPalette,
  type OwnRole,
  ownPaletteFor,
  paletteFor,
  type Readability,
  swatchesFor,
  type ThemeId,
  toAppError,
} from '@avchetan/shared';
import { useState } from 'react';
import { HelpLink } from '../help-link';
import {
  useAppearance,
  useColorScheme,
  useSaveDeviceColours,
  useSystemAccent,
} from '../queries/appearance';
import { useAction } from '../queries/organize';
import { ColourField } from './colour-field';
import { QuietButton } from './ui';

const LABELS: Record<OwnColourRole, string> = {
  accent: 'Accent',
  surface: 'Background',
  surfaceRaised: 'Panels',
  ink: 'Text',
  inkMuted: 'Muted text',
};

/** A colour as a `#rrggbb` swatch: Mica's see-through panels laid over its page. */
function opaque(color: string, page: string): string {
  const { r, g, b } = flatten(color, page);
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Your palette with one colour changed, or undefined when nothing is left. */
function changed(yours: OwnPalette | undefined, next: OwnPalette): OwnPalette | undefined {
  const merged = { ...yours, ...next };
  return isEmptyPalette(merged) ? undefined : merged;
}

/** Each warning once: under a colour of the pair that you set, else under its first. */
function warnedUnder(problem: Readability, yours: OwnPalette | undefined): OwnRole | undefined {
  return problem.roles.find((role) => role !== 'chart' && yours?.[role]) ?? problem.roles[0];
}

/** *Reset to default*: a theme's own colours again, light and dark. */
function withoutTheme(colours: OwnColours, theme: ThemeId): OwnColours {
  return withThemeColours(
    withThemeColours(colours, theme, false, undefined),
    theme,
    true,
    undefined,
  );
}

/**
 * Settings → Appearance → Colours (docs/product/new-look.md §6): the shown theme's colours,
 * light or dark, synced unless this PC keeps its own.
 */
export function ColoursSetting() {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceColours();
  const setSynced = useAction('appearance.setColours');
  const [editing, setEditing] = useState<ColorScheme>(useColorScheme());
  const data = appearance.data;
  const accent = useSystemAccent(data?.systemAccent ?? false);
  if (!data) return null;

  const theme = shownTheme(data);
  const dark = editing === 'dark';
  const own = shownColours(data);
  const ownHere = data.ownColours !== null;
  const base = paletteFor(theme, editing);
  const yours = ownPaletteFor(own, theme.id, dark);
  const problems = hardToRead(shownPalette(theme, editing, data, accent.data?.[editing]));
  const busy = saveDevice.isPending || setSynced.isPending;
  const following = data.systemAccent;

  const save = (colours: OwnColours) =>
    ownHere ? saveDevice.mutate({ ownColours: colours }) : setSynced.mutate({ colours });
  const savePalette = (palette: OwnPalette | undefined) =>
    save(withThemeColours(own, theme.id, dark, palette));
  const setChart = (index: number, colour: string | null) => {
    const chart = [...(yours?.chart ?? base.chart)] as [string, string, string];
    chart[index] = colour ?? (base.chart[index] as string);
    const same = chart.every((c, i) => c === base.chart[i]);
    savePalette(changed({ ...yours, chart: undefined }, same ? {} : { chart }));
  };
  const lightYours = ownPaletteFor(own, theme.id, false);
  const error = saveDevice.error ?? setSynced.error;

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="pb-2 font-medium">Colours</legend>
      <p className="text-sm text-ink-muted">
        {theme.name}'s colours, for{' '}
        {ownHere ? 'this PC only.' : 'every device that shows it, unless one keeps its own.'}
      </p>
      <div role="tablist" aria-label="Colours for" className="flex gap-1">
        {(['light', 'dark'] as const).map((scheme) => (
          <button
            key={scheme}
            type="button"
            role="tab"
            aria-selected={editing === scheme}
            onClick={() => setEditing(scheme)}
            className={`rounded-lg px-3 py-1 text-sm ${
              editing === scheme ? 'bg-accent-soft font-medium' : 'hover:bg-surface-subtle'
            }`}
          >
            {scheme === 'light' ? 'Light' : 'Dark'}
          </button>
        ))}
      </div>
      {OWN_COLOUR_ROLES.map((role) => (
        <ColourField
          key={role}
          label={LABELS[role]}
          defaultName="the theme's own"
          defaultColour={opaque(base[role], base.surface)}
          chosen={yours?.[role]}
          swatches={swatchesFor(base, role)}
          problems={problems.filter((p) => warnedUnder(p, yours) === role).map((p) => p.message)}
          disabled={busy || (role === 'accent' && following)}
          onChange={(colour) =>
            savePalette(changed({ ...yours, [role]: undefined }, colour ? { [role]: colour } : {}))
          }
        />
      ))}
      {following ? (
        <p className="text-sm text-ink-muted">
          The accent follows Windows' accent colour
          {accent.data === null ? ', but Windows doesn’t say what it is, so the theme’s shows' : ''}
          .
        </p>
      ) : null}
      {[0, 1, 2].map((index) => (
        <ColourField
          key={`chart-${index}`}
          label={`Chart ${index + 1}`}
          defaultName="the theme's own"
          defaultColour={base.chart[index] as string}
          chosen={yours?.chart?.[index] === base.chart[index] ? undefined : yours?.chart?.[index]}
          swatches={swatchesFor(base, 'chart', index)}
          disabled={busy}
          onChange={(colour) => setChart(index, colour)}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        {dark ? (
          <QuietButton
            disabled={busy || isEmptyPalette(lightYours)}
            onClick={() => savePalette(makeDarkFromLight(lightYours ?? {}, theme.dark))}
          >
            Make dark from light
          </QuietButton>
        ) : null}
        <QuietButton
          label={`Reset ${theme.name}'s colours to default, light and dark`}
          disabled={busy || own[theme.id] === undefined}
          onClick={() => save(withoutTheme(own, theme.id))}
        >
          Reset to default
        </QuietButton>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={ownHere}
          disabled={busy}
          onChange={(event) =>
            saveDevice.mutate({ ownColours: event.target.checked ? data.syncedColours : null })
          }
        />
        Use different colours on this PC
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={following}
          disabled={busy}
          onChange={(event) => saveDevice.mutate({ systemAccent: event.target.checked })}
        />
        Follow Windows' accent colour
      </label>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save your colours. Try again. <HelpLink code={toAppError(error).code} />
        </p>
      ) : null}
    </fieldset>
  );
}
