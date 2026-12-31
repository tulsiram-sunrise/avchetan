import type { CommandPlan, PlannedRun } from '@avchetan/core';

/** What Enter will do, under the capture box in command mode (docs/product/command-mode.md). */
export function PlanLine({
  plan,
  choice,
  armed = false,
}: {
  plan: CommandPlan;
  choice: number;
  /** The first Enter was pressed on a command with several changes. */
  armed?: boolean;
}) {
  switch (plan.kind) {
    case 'hint':
      return <p className="text-ink-muted">{plan.text}</p>;
    case 'run':
      return (
        <div>
          <p className="text-ink">
            {plan.label}
            {plan.confirm ? null : <span className="text-ink-muted"> · Enter</span>}
          </p>
          <Steps run={plan} armed={armed} />
        </div>
      );
    case 'choose':
      return (
        <div>
          <p className="text-ink-muted">{plan.label}</p>
          <ul>
            {plan.options.map((option, index) => (
              <li
                key={option.key}
                className={index === choice ? 'font-medium text-accent' : 'text-ink'}
              >
                {index === choice ? '› ' : '  '}
                {option.label}
              </li>
            ))}
          </ul>
          {plan.options[choice] ? <Steps run={plan.options[choice]} armed={armed} /> : null}
        </div>
      );
    case 'ask_ai':
      return <p className="text-ink-muted">Not a command. Enter asks the AI to read it as one</p>;
    case 'error':
      return <p className="text-ink-muted">{plan.message}</p>;
  }
}

/** A taught command's steps, and the second Enter when it makes several changes. */
function Steps({ run, armed }: { run: PlannedRun; armed: boolean }) {
  const { steps = [], confirm } = run;
  if (steps.length < 2) return null;
  return (
    <>
      <ol className="mt-1 list-decimal pl-5 text-ink">
        {steps.map((step, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps keep their order, and may repeat
          <li key={index}>{step.text}</li>
        ))}
      </ol>
      {confirm ? (
        <p className={armed ? 'font-medium text-accent' : 'text-ink-muted'}>
          {armed
            ? 'Enter again to run · Esc to cancel'
            : 'Several changes · Enter, then Enter again'}
        </p>
      ) : null}
    </>
  );
}
