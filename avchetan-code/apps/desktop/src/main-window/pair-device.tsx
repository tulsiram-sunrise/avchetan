import { createLogger } from '@avchetan/shared';
import { useState } from 'react';
import { encode } from 'uqr';
import { usePairingCode } from '../queries/sync';
import { ActionError, QuietButton } from './ui';

const log = createLogger('settings');

/** Drawn from the code's squares, so nothing is stored as an image (deployment-modes.md). */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 });
  const squares = data.flatMap((row, y) =>
    row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
  );
  return (
    <svg
      role="img"
      aria-label="Pairing code"
      viewBox={`0 0 ${size} ${size}`}
      className="h-56 w-56 rounded-lg bg-white"
      shapeRendering="crispEdges"
    >
      <path d={squares.join('')} fill="#000" />
    </svg>
  );
}

/**
 * The same code as text, for a second PC or a phone that can't scan (security spec §4). It
 * carries the hub's key, so the other device checks the hub without trusting the network.
 */
function CopyAsText({ text }: { text: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  return (
    <div className="flex items-center gap-2 text-sm">
      <QuietButton
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setCopied('yes'),
            () => {
              log.warn('could not copy the pairing code');
              setCopied('failed');
            },
          )
        }
      >
        Copy as text
      </QuietButton>
      <span role="status" className="text-ink-muted">
        {copied === 'yes'
          ? 'Copied. Paste it on the other device within 10 minutes.'
          : copied === 'failed'
            ? "Couldn't copy. Try again."
            : ''}
      </span>
    </div>
  );
}

/** A one-time code that pairs a phone (by scanning) or another PC (pasted as text). */
export function PairDevice() {
  const code = usePairingCode();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {code.data ? (
          <QuietButton onClick={() => code.reset()}>Hide the code</QuietButton>
        ) : (
          <QuietButton disabled={code.isPending} onClick={() => code.mutate()}>
            Pair a phone or PC
          </QuietButton>
        )}
      </div>

      {code.data ? (
        <div className="flex flex-col gap-2">
          <QrCode text={code.data} />
          <p className="text-sm text-ink-muted">
            On the phone, open Avchetan, then More → Sync → Scan pairing code. For another PC, or a
            phone that can't scan, copy the code as text and paste it there under Pair with a code.
            The code works once, for 10 minutes; make a new one for each device. Anyone who gets it
            in that time can pair, so carry it yourself.
          </p>
          <CopyAsText text={code.data} />
        </div>
      ) : null}
      <ActionError errors={[code.error]} />
    </div>
  );
}
