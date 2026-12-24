import { createLogger } from '@avchetan/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getVersion } from '@tauri-apps/api/app';
import { GUIDE_URL, openExternal, REPORT_PROBLEM_URL } from '../help';
import { useServices } from '../services-context';
import { DetailedLogSetting } from './detailed-log-setting';
import { ActionError, QuietButton } from './ui';

const log = createLogger('settings');

/** Settings → General → About: the version, the guide, a problem report and the log. */
export function AboutSetting() {
  const { files } = useServices().platform;
  const version = useQuery({ queryKey: ['native', 'version'], queryFn: getVersion });
  const openLogs = useMutation({ mutationFn: () => files.openFolder('logs') });
  const open = (url: string) => () =>
    void openExternal(url).catch(() => log.warn('could not open a link'));

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">About</h2>
      <p className="text-sm text-ink-muted">Avchetan {version.data ?? ''}</p>
      <div className="flex gap-2">
        <QuietButton onClick={open(`${GUIDE_URL}/`)}>User guide</QuietButton>
        <QuietButton onClick={open(REPORT_PROBLEM_URL)}>Report a problem</QuietButton>
      </div>
      <p className="pt-2 text-sm text-ink-muted">
        The log records what Avchetan did and any error codes, never what you wrote. Attach it to a
        problem report when asked.
      </p>
      <div className="flex gap-2">
        <QuietButton onClick={() => openLogs.mutate()}>Open log folder</QuietButton>
      </div>
      <ActionError errors={[openLogs.error]} />
      <DetailedLogSetting />
    </section>
  );
}
