import { createLogger } from '@avchetan/shared';
import { openExternal, UPDATE_STEPS_URL } from '../help';
import {
  useHideNewVersion,
  useNewVersion,
  useNewVersionCheck,
  useSetNewVersionCheck,
} from '../queries/new-version';
import { ActionError, QuietButton } from './ui';

const log = createLogger('updates');

function Link(props: { url: string; children: string }) {
  return (
    <button
      type="button"
      className="text-accent underline"
      onClick={() => void openExternal(props.url).catch(() => log.warn('could not open a link'))}
    >
      {props.children}
    </button>
  );
}

function Notice(props: { version: string; url: string }) {
  return (
    <>
      Avchetan {props.version} is out. <Link url={props.url}>Download</Link> ·{' '}
      <Link url={UPDATE_STEPS_URL}>How to update</Link>
    </>
  );
}

/** One quiet line at the top of Today, until **Not now** (docs/product/phone-screen-time.md §7). */
export function NewVersionLine() {
  const found = useNewVersion().data;
  const hide = useHideNewVersion();
  if (!found || found.hidden) return null;
  return (
    <section aria-label="New version" className="mb-4 flex flex-col gap-1 text-sm text-ink-muted">
      <div className="flex flex-wrap items-center gap-3">
        <p>
          <Notice version={found.version} url={found.url} />
        </p>
        <QuietButton
          label={`Not now, hide Avchetan ${found.version}`}
          disabled={hide.isPending}
          onClick={() => hide.mutate(found.version)}
        >
          Not now
        </QuietButton>
      </div>
      <ActionError errors={[hide.error]} />
    </section>
  );
}

/** Under the version in Settings → General → About, also after **Not now**. */
export function NewVersionAbout() {
  const found = useNewVersion().data;
  if (!found) return null;
  return (
    <p className="text-sm text-ink-muted">
      <Notice version={found.version} url={found.url} />
    </p>
  );
}

/** On by default; in Settings → General → About and on setup's last step. */
export function NewVersionSwitch() {
  const setting = useNewVersionCheck();
  const change = useSetNewVersionCheck();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={(change.isPending ? change.variables : setting.data) ?? true}
          disabled={!setting.isSuccess || change.isPending}
          onChange={(event) => change.mutate(event.target.checked)}
        />
        Check for new versions
      </label>
      <p className="text-sm text-ink-muted">
        Once a day, asks GitHub for the latest version number and sends nothing about you. Nothing
        is downloaded.
      </p>
      <ActionError errors={[change.error]} />
    </div>
  );
}
