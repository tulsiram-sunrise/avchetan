import { createLogger } from '@avchetan/shared';
import { GUIDE_URL, openExternal } from '../help';
import { MainButton } from './buttons';
import { useScreenTimeSettings } from './screen-time-setting';
import { ActionError, QuietButton } from './ui';

const log = createLogger('screen-time');

/**
 * Once, on Days after updating to v0.8.0 (docs/product/screen-time.md §1): offers screen time.
 * **Not now** is the safe choice; either answer hides it for good. Settings → Screen time later.
 */
export function ScreenTimeOffer() {
  const { settings, change } = useScreenTimeSettings();
  const current = settings.data;
  if (!current || current.offered || current.enabled) return null;

  return (
    <section
      aria-label="Screen time"
      className="mb-4 flex flex-col gap-2 rounded-lg bg-accent/10 px-4 py-3 text-sm"
    >
      <p className="font-medium">Avchetan can count how long you spend in each app. Turn on?</p>
      <p className="text-ink-muted">
        Only app names and totals are kept on your devices, never window titles. You can pause it,
        forget the last hour or delete it any time.{' '}
        <button
          type="button"
          className="underline"
          onClick={() =>
            void openExternal(`${GUIDE_URL}/screen-time`).catch(() =>
              log.warn('could not open a link'),
            )
          }
        >
          How it works
        </button>
      </p>
      <div className="flex gap-2">
        <QuietButton disabled={change.isPending} onClick={() => change.mutate({ offered: true })}>
          Not now
        </QuietButton>
        <MainButton
          disabled={change.isPending}
          onClick={() => change.mutate({ enabled: true, offered: true })}
        >
          Turn on
        </MainButton>
      </div>
      <ActionError errors={[change.error]} />
    </section>
  );
}
