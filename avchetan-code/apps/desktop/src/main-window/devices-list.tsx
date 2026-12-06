import type { DevicePlatform } from '@avchetan/db';
import { formatAgo } from '@avchetan/shared';
import { useState } from 'react';
import { HelpLink } from '../help-link';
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

type Device = {
  id: string;
  name: string;
  platform: DevicePlatform;
  lastSeenAt: string | null;
  createdAt: string;
  paired: boolean;
};

function DeviceRow(props: { device: Device; isThisPc: boolean }) {
  const { device, isThisPc } = props;
  const remove = useRemoveHubDevice();
  const [confirming, setConfirming] = useState(false);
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
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-lg bg-danger px-3 py-1 text-xs text-white disabled:opacity-50"
              disabled={remove.isPending}
              onClick={() => remove.mutate(device.id, { onSuccess: () => setConfirming(false) })}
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
                />
              ))}
            </ul>
          ) : hub.isPending ? (
            <p className="text-sm text-ink-muted">Asking the hub…</p>
          ) : null}
          <ActionError errors={[hub.error]} />
        </>
      ) : null}
    </div>
  );
}
