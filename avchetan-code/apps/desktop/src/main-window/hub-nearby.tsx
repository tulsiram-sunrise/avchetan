import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { loadNearby, saveNearby, showToPhone } from '../services/nearby';
import { useServices } from '../services-context';
import { ActionError, QuietButton } from './ui';

const STATUS_KEY = ['native', 'nearby'] as const;
const SWITCH_KEY = ['settings', 'nearby'] as const;

function minutesText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? 'less than a minute' : `${minutes} minutes`;
}

/**
 * Home Hub → **Let my phone find this PC over Bluetooth** (docs/product/screen-time-goals.md §4),
 * for networks where the phone can't find it by itself. Only while the hub runs, and only on a PC
 * whose Bluetooth can broadcast.
 */
export function HubNearby(props: { running: boolean }) {
  const { store, platform } = useServices();
  const { hub, secrets, fetch, nearby } = platform;
  const deps = { store, hub, secrets, fetch, nearby };
  const queryClient = useQueryClient();
  const hintId = useId();
  const status = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => nearby.status(),
    refetchInterval: 5_000,
    enabled: props.running,
  });
  const enabled = useQuery({ queryKey: SWITCH_KEY, queryFn: () => loadNearby(store) });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    void queryClient.invalidateQueries({ queryKey: SWITCH_KEY });
  };
  const show = useMutation({ mutationFn: () => showToPhone(deps), onSettled: refresh });
  const change = useMutation({
    mutationFn: (on: boolean) => saveNearby(deps, on),
    onSuccess: (_, on) => {
      if (on) show.mutate();
      else show.reset();
    },
    onSettled: refresh,
  });

  if (!props.running || !status.data || status.data.bluetooth === 'none') return null;
  const { bluetooth, secondsLeft } = status.data;
  const on = enabled.data ?? false;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          disabled={enabled.data === undefined || change.isPending}
          aria-describedby={hintId}
          onChange={(event) => change.mutate(event.target.checked)}
        />
        Let my phone find this PC over Bluetooth
      </label>
      <p id={hintId} className="text-ink-muted">
        For networks where your phone can't find this PC by itself, such as some offices and hotels.
        This PC sends its local address for 5 minutes after Avchetan starts, when it gets a new
        address, and when you click the button.
      </p>
      {on ? (
        <div className="flex flex-wrap items-center gap-2">
          <QuietButton
            disabled={show.isPending || bluetooth === 'off'}
            onClick={() => show.mutate()}
          >
            {show.isPending ? 'Starting…' : 'Show this PC to my phone'}
          </QuietButton>
          <span role="status" className="text-ink-muted">
            {bluetooth === 'off'
              ? 'Bluetooth is off on this PC. Turn it on in Windows’ settings.'
              : secondsLeft > 0
                ? `Your phone can find this PC for ${minutesText(secondsLeft)}.`
                : ''}
          </span>
        </div>
      ) : null}
      <ActionError errors={[show.error, change.error, enabled.error]} />
    </div>
  );
}
