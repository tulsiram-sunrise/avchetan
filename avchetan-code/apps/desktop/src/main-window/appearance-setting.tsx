import { shownTheme } from '@avchetan/core';
import {
  defaultLayout,
  LAYOUT_IDS,
  type LayoutId,
  THEMES,
  type ThemeId,
  toAppError,
} from '@avchetan/shared';
import { HelpLink } from '../help-link';
import { useAppearance, useSaveDeviceAppearance } from '../queries/appearance';
import { useAction } from '../queries/organize';
import { ModeRadios, ThemeRadios } from './appearance-choices';
import { ColoursSetting } from './appearance-colours';
import { LAYOUT_LABELS } from './frame/navigation';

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
        <ThemeRadios shown={shown} disabled={busy} onChoose={chooseTheme} />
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
        <ModeRadios
          mode={data?.mode}
          disabled={busy}
          onChoose={(mode) => saveDevice.mutate({ mode })}
        />
      </fieldset>
      <ColoursSetting />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          Couldn't save this setting. Try again. <HelpLink code={toAppError(error).code} />
        </p>
      ) : null}
    </>
  );
}
