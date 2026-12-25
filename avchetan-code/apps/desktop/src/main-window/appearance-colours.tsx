import { colourEditor, shownTheme } from '@avchetan/core';
import {
  type ColorScheme,
  flatten,
  OWN_COLOUR_ROLES,
  type OwnColourRole,
  type OwnColours,
  swatchesFor,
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

/**
 * Settings → Appearance → Colours (docs/product/new-look.md §6): the shown theme's colours,
 * light or dark, synced unless this PC keeps its own. What it shows and does is core's
 * `colourEditor`, shared with the phone.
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
  const editor = colourEditor({
    theme,
    scheme: editing,
    colours: data,
    systemAccent: accent.data?.[editing],
  });
  const { base, yours, ownHere } = editor;
  const busy = saveDevice.isPending || setSynced.isPending;
  const following = data.systemAccent;
  const save = (colours: OwnColours | undefined) => {
    if (!colours) return;
    if (ownHere) saveDevice.mutate({ ownColours: colours });
    else setSynced.mutate({ colours });
  };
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
          problems={editor.problemsFor(role)}
          disabled={busy || (role === 'accent' && following)}
          onChange={(colour) => save(editor.setColour(role, colour))}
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
          chosen={editor.chartColour(index)}
          swatches={swatchesFor(base, 'chart', index)}
          disabled={busy}
          onChange={(colour) => save(editor.setChartColour(index, colour))}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        {editing === 'dark' ? (
          <QuietButton
            disabled={busy || editor.makeDarkFromLight() === undefined}
            onClick={() => save(editor.makeDarkFromLight())}
          >
            Make dark from light
          </QuietButton>
        ) : null}
        <QuietButton
          label={`Reset ${theme.name}'s colours to default, light and dark`}
          disabled={busy || !editor.changed}
          onClick={() => save(editor.reset())}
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
