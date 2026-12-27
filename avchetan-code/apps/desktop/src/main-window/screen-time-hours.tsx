import {
  type DeviceSplit,
  hourBarTop,
  type ScreenHour,
  screenHoursText,
  screenHourText,
} from '@avchetan/core';
import { useState } from 'react';

const HEIGHT = 80;
/** The hours named under the bars. */
const NAMED = [0, 6, 12, 18];

/**
 * A bar for each hour of the day (docs/product/phone-screen-time.md §2): the PCs' time at the
 * bottom, the phone's on top, always in that order, so the two shades are never the only sign.
 * Pointing at an hour writes its minutes beside the legend; a screen reader gets them all.
 */
export function ScreenTimeHours(props: { hours: ScreenHour[]; devices: DeviceSplit }) {
  const { hours, devices } = props;
  const [pointed, setPointed] = useState<number | null>(null);
  const top = hourBarTop(hours);
  const height = (seconds: number) =>
    seconds > 0 ? Math.max(2, Math.round((seconds / top) * HEIGHT)) : 0;
  const shown = pointed === null ? undefined : hours[pointed];
  const both = devices.pcSec > 0 && devices.phoneSec > 0;
  return (
    <div className="flex flex-col gap-1">
      <div role="img" aria-label={screenHoursText(hours)} onPointerLeave={() => setPointed(null)}>
        <div className="flex border-b border-line" style={{ height: HEIGHT + 2 }}>
          {hours.map((hour) => (
            <div
              key={hour.hour}
              className={`flex flex-1 flex-col justify-end gap-px px-px ${
                pointed === hour.hour ? 'bg-surface' : ''
              }`}
              onPointerEnter={() => setPointed(hour.hour)}
            >
              {hour.phoneSec > 0 ? (
                <div
                  className="rounded-t-sm bg-chart-2"
                  style={{ height: height(hour.phoneSec) }}
                />
              ) : null}
              {hour.pcSec > 0 ? (
                <div
                  className={`bg-chart-1 ${hour.phoneSec > 0 ? '' : 'rounded-t-sm'}`}
                  style={{ height: height(hour.pcSec) }}
                />
              ) : null}
            </div>
          ))}
        </div>
        <div className="flex text-xs text-ink-muted">
          {NAMED.map((hour) => (
            <span key={hour} className="flex-1">
              {String(hour).padStart(2, '0')}
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="flex min-h-4 gap-4 text-xs text-ink-muted">
        {both ? (
          <>
            <Legend shade="bg-chart-1" name="PC" />
            <Legend shade="bg-chart-2" name="Phone" />
          </>
        ) : null}
        <span className="ml-auto">{shown ? screenHourText(shown) : ''}</span>
      </div>
    </div>
  );
}

function Legend({ shade, name }: { shade: string; name: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-sm ${shade}`} />
      {name}
    </span>
  );
}
