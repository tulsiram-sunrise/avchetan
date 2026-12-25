import type { CommandPlan } from '@avchetan/core';

/** What Enter will do, under the capture box in command mode (docs/product/command-mode.md). */
export function PlanLine({ plan, choice }: { plan: CommandPlan; choice: number }) {
  switch (plan.kind) {
    case 'hint':
      return <p className="text-ink-muted">{plan.text}</p>;
    case 'run':
      return (
        <p className="text-ink">
          {plan.label} <span className="text-ink-muted">· Enter</span>
        </p>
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
        </div>
      );
    case 'ask_ai':
      return <p className="text-ink-muted">Not a command. Enter asks the AI to read it as one</p>;
    case 'error':
      return <p className="text-ink-muted">{plan.message}</p>;
  }
}
