import type { DevicePlatform } from '@avchetan/db';
import { formatAgo } from '@avchetan/shared';
import { useId, useState } from 'react';
import { HelpLink } from '../help-link';
import { useMakeNewRecoveryKey } from '../queries/recovery-key';
import { useHubDevices, useRemoveHubDevice } from '../queries/sync';
import { ActionError, QuietButton } from './ui';

const PLATFORM: Record<DevicePlatform, string> = {
  windows: 'Windows PC',
  macos: 'Mac',
  linux: 'Linux PC',
  android: 'Android phone',
  ios: 'iPhone',
  server: 'Server',
};

/** After this long without a sync, the list says so: the device holds back the purge (ADR-0043). */
const SILENT_AFTER_DAYS = 90;
const DAY_MS = 86_400_000;

type Device = {
  id: string;
  name: string;
  platform: DevicePlatform;
  lastSeenAt: string | null;
  createdAt: string;
  paired: boolean;
};

/** Not synced for 90 days: since it last did, or since it paired when it never has. */
const isSilent = (device: Device, nowMs: number) =>
  nowMs - Date.parse(device.lastSeenAt ?? device.createdAt) >= SILENT_AFTER_DAYS * DAY_MS;

function DeviceRow(props: {
  device: Device;
  isThisPc: boolean;
  /** After a removal the person said was a lost or stolen device. */
  onLost: () => void;
}) {
  const { device, isThisPc, onLost } = props;
  const remove = useRemoveHubDevice();
  const [confirming, setConfirming] = useState(false);
  // Never ticked for you: a replaced phone isn't lost (answers spec §1).
  const [lost, setLost] = useState(false);
  const lostId = useId();
  const now = Date.now();

  return (
    <li className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <div className="flex-1 text-sm">
          <span className="font-medium">{device.name}</span>
          <span className="text-ink-muted">
            {' · '}
            {PLATFORM[device.platform]}
            {isThisPc ? ' · this PC' : ''}
          </span>
          <div className="text-xs text-ink-muted">
            {device.paired
              ? `Paired ${formatAgo(device.createdAt, now)}`
              : 'Synced before v0.6.0 and hasn’t paired again'}
            {' · '}
            {device.lastSeenAt
              ? `last synced ${formatAgo(device.lastSeenAt, now)}`
              : 'not synced yet'}
          </div>
          {!isThisPc && isSilent(device, now) ? (
            <p className="mt-1 text-xs">
              Hasn’t synced for {SILENT_AFTER_DAYS} days. Remove it if you no longer use it.
            </p>
          ) : null}
        </div>
        {isThisPc || confirming ? null : (
          <QuietButton label={`Remove ${device.name}`} onClick={() => setConfirming(true)}>
            Remove
          </QuietButton>
        )}
      </div>
      {confirming ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            Remove {device.name}? It stops syncing at once and the other devices keep working. What
            is on it stays on it; to sync it again, pair it again.
          </p>
          <div className="flex items-start gap-2 text-sm">
            <input
              id={lostId}
              type="checkbox"
              className="mt-1"
              checked={lost}
              disabled={remove.isPending}
              onChange={(event) => setLost(event.target.checked)}
            />
            <label htmlFor={lostId}>
              Was it lost or stolen? Also make a new recovery key, so the one on it opens nothing
              made from now on.
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-lg bg-danger px-3 py-1 text-xs text-on-danger disabled:opacity-50"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(device.id, {
                  onSuccess: () => {
                    setConfirming(false);
                    if (lost) onLost();
                  },
                })
              }
            >
              {remove.isPending ? 'Removing…' : 'Remove'}
            </button>
            <QuietButton
              focusOnShow
              disabled={remove.isPending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </QuietButton>
          </div>
          <ActionError errors={[remove.error]} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Settings → Hub & sync → Devices (security spec §5): each device paired with the hub, and
 * Remove, which stops that device's key only. No remote wipe.
 */
export function DevicesList(props: { enabled: boolean }) {
  const hub = useHubDevices(props.enabled);
  const [open, setOpen] = useState(false);
  // Here, not in the row: the removed device's row goes once the list is read again.
  const makeKey = useMakeNewRecoveryKey();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-medium">Devices</h3>
        <QuietButton expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show devices'}
        </QuietButton>
      </div>
      {open ? (
        <>
          <p className="text-sm text-ink-muted">
            Every device paired with your hub. Remove one you no longer use, or one that was lost or
            stolen. <HelpLink code="device_removed" />
          </p>
          {hub.data ? (
            <ul className="flex flex-col">
              {hub.data.devices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  isThisPc={device.id === hub.data.thisDevice}
                  onLost={() => makeKey.mutate()}
                />
              ))}
            </ul>
          ) : hub.isPending ? (
            <p className="text-sm text-ink-muted">Asking the hub…</p>
          ) : null}
          {makeKey.isPending ? (
            <p role="status" className="text-sm text-ink-muted">
              Making a new recovery key…
            </p>
          ) : null}
          {makeKey.data === 'refused' || makeKey.isError ? (
            <p role="alert" className="text-sm">
              The device was removed, but no new recovery key was made
              {makeKey.data === 'refused' ? ", as Windows Hello didn't confirm it's you" : ''}. Make
              one in Settings → Your data.
            </p>
          ) : null}
          <ActionError errors={[hub.error, makeKey.error]} />
        </>
      ) : null}
    </div>
  );
}
