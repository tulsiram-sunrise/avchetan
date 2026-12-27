import { displayAppName } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useToday } from '../queries/days';
import { useAction } from '../queries/organize';
import { useServices } from '../services-context';
import { AppIcon } from './app-icon';
import { ActionError, dangerSmallClass, fieldClass, QuietButton } from './ui';

/**
 * Settings → Screen time → **Ignored apps**: the synced list **Ignore app** on the card adds to
 * (docs/product/screen-time.md#4-the-screen-time-card). **Take off** records it again from now on;
 * the time deleted when it was ignored doesn't come back.
 */
export function IgnoredApps() {
  const { store } = useServices();
  const ignored = useQuery({
    queryKey: ['screen_time', 'ignored'],
    queryFn: () => store.repos.screenTime.listIgnoredApps(store.db),
  });
  const takeOff = useAction('screen.unignoreApp');
  const rows = ignored.data ?? [];
  return (
    <div className="flex flex-col gap-1 text-sm">
      <h3 className="font-medium">Ignored apps</h3>
      {rows.length === 0 ? (
        <p className="text-ink-muted">
          None. <strong>Ignore app</strong> on the Screen time card on Days adds one.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((row) => {
            const name = displayAppName(row.app, row.appName);
            return (
              <li key={row.id} className="flex items-center gap-2">
                <AppIcon app={row.app} name={name} />
                <span className="flex-1">{name}</span>
                <QuietButton
                  label={`Take ${name} off the ignored apps`}
                  disabled={takeOff.isPending}
                  onClick={() => takeOff.mutate({ app: row.app })}
                >
                  Take off
                </QuietButton>
              </li>
            );
          })}
        </ul>
      )}
      <ActionError errors={[ignored.error, takeOff.error]} />
    </div>
  );
}

type Range = 'dates' | 'everything';

/** Settings → Screen time → **Delete screen time…**: dates, or everything, on every device. */
export function DeleteScreenTime() {
  const today = useToday();
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<Range>('dates');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const remove = useAction('screen.deleteRange');
  const [done, setDone] = useState(false);
  const fromId = useId();
  const toId = useId();
  const backwards = range === 'dates' && from > to;

  if (!open) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <QuietButton
          onClick={() => {
            setOpen(true);
            setDone(false);
          }}
        >
          Delete screen time…
        </QuietButton>
        {done ? <span className="text-ink-muted">Deleted.</span> : null}
      </div>
    );
  }
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="font-medium">Delete screen time</legend>
      <label className="flex flex-wrap items-center gap-2">
        <input
          type="radio"
          name="screen-delete-range"
          checked={range === 'dates'}
          onChange={() => setRange('dates')}
        />
        These days:
      </label>
      <div className="ml-6 flex flex-wrap items-center gap-2">
        <label htmlFor={fromId}>From</label>
        <input
          id={fromId}
          type="date"
          className={fieldClass}
          value={from}
          max={today}
          disabled={range !== 'dates'}
          onChange={(event) => setFrom(event.target.value)}
        />
        <label htmlFor={toId}>to</label>
        <input
          id={toId}
          type="date"
          className={fieldClass}
          value={to}
          max={today}
          disabled={range !== 'dates'}
          onChange={(event) => setTo(event.target.value)}
        />
      </div>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name="screen-delete-range"
          checked={range === 'everything'}
          onChange={() => setRange('everything')}
        />
        Everything
      </label>
      {backwards ? <p className="text-danger">The first day is after the last.</p> : null}
      <p>
        This deletes the screen time on all your devices, from every PC and the phone. Activities
        you logged from focus blocks stay. It can’t be undone.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className={dangerSmallClass}
          disabled={remove.isPending || backwards || (range === 'dates' && (!from || !to))}
          onClick={() =>
            remove.mutate(range === 'everything' ? { everything: true } : { from, to }, {
              onSuccess: () => {
                setOpen(false);
                setDone(true);
              },
            })
          }
        >
          {remove.isPending ? 'Deleting…' : 'Delete'}
        </button>
        <QuietButton focusOnShow disabled={remove.isPending} onClick={() => setOpen(false)}>
          Cancel
        </QuietButton>
      </div>
      <ActionError errors={[remove.error]} />
    </fieldset>
  );
}
