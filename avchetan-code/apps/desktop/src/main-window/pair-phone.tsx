import { encode } from 'uqr';
import { usePairingCode } from '../queries/sync';
import { ActionError, QuietButton } from './ui';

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

export function PairPhone() {
  const code = usePairingCode();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {code.data ? (
          <QuietButton onClick={() => code.reset()}>Hide the code</QuietButton>
        ) : (
          <QuietButton disabled={code.isPending} onClick={() => code.mutate()}>
            Pair a phone
          </QuietButton>
        )}
      </div>

      {code.data ? (
        <div className="flex flex-col gap-2">
          <QrCode text={code.data} />
          <p className="text-sm text-ink-muted">
            On the phone, open Avchetan, then More → Sync → Scan pairing code. The code works once,
            for 10 minutes; make a new one for each device.
          </p>
        </div>
      ) : null}
      <ActionError errors={[code.error]} />
    </div>
  );
}
