import { shownTheme } from '@avchetan/core';
import { useAppearance, useSaveDeviceAppearance } from '../queries/appearance';
import { useAction } from '../queries/organize';
import { ModeRadios, ThemeRadios } from './appearance-choices';
import { ActionError, QuietButton } from './ui';

/**
 * Setup's first step on a new install (docs/product/new-look.md §4): the six themes and light or
 * dark, Classic already picked, so Next keeps it. A pick shows at once; the theme syncs.
 */
export function ChooseLook(props: { onNext: () => void }) {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceAppearance();
  const setSynced = useAction('appearance.setTheme');
  const data = appearance.data;
  const busy = !appearance.isSuccess || saveDevice.isPending || setSynced.isPending;
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold">Choose a look</h1>
        <p className="text-sm text-ink-muted">
          You can change it any time in Settings → Appearance.
        </p>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-medium">Theme</legend>
        <ThemeRadios
          shown={data ? shownTheme(data).id : undefined}
          disabled={busy}
          onChoose={(theme) => setSynced.mutate({ theme })}
        />
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 font-medium">Light or dark</legend>
        <ModeRadios
          mode={data?.mode}
          disabled={busy}
          onChoose={(mode) => saveDevice.mutate({ mode })}
        />
      </fieldset>
      <div>
        <QuietButton disabled={busy} onClick={props.onNext}>
          Next
        </QuietButton>
      </div>
      <ActionError errors={[saveDevice.error, setSynced.error, appearance.error]} />
    </div>
  );
}
