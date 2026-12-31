import {
  type MetricChoice,
  type MetricRow,
  type MetricRowProblem,
  nextMetricKey,
} from '@avchetan/core';
import { useEffect, useRef, useState } from 'react';
import { fieldClass, QuietButton } from './ui';

/**
 * Numbers as rows: what each is (in words, with its unit) and its value, with *Remove* and *Add a
 * number*. Used for an activity's numbers and a shortcut's.
 */
export function MetricRowsFields(props: {
  choices: readonly MetricChoice[];
  rows: readonly MetricRow[];
  problems: readonly MetricRowProblem[];
  onChange: (rows: MetricRow[]) => void;
  /** Puts the keyboard in the first value when the rows appear. */
  focusFirst?: boolean;
}) {
  const { choices, rows, problems, onChange } = props;
  // The value field to focus: the first when the editor opens, a new row's when one is added.
  const box = useRef<HTMLDivElement>(null);
  const [focusRow, setFocusRow] = useState<number | null>(props.focusFirst ? 0 : null);
  useEffect(() => {
    if (focusRow === null) return;
    box.current?.querySelectorAll<HTMLInputElement>('input[data-value]')[focusRow]?.focus();
    setFocusRow(null);
  }, [focusRow]);
  const change = (index: number, patch: Partial<MetricRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div ref={box} className="flex flex-col gap-2">
      {rows.map((row, index) => {
        const choice = choices.find((c) => c.key === row.key);
        const problem = problems.find((p) => p.index === index);
        return (
          // Rows have no ID; the index is their identity while the editor is open.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={index} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Number ${index + 1}`}
                className={`${fieldClass} text-xs`}
                value={row.key}
                onChange={(event) => change(index, { key: event.target.value })}
              >
                {choices.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                    {c.unit ? ` (${c.unit})` : ''}
                  </option>
                ))}
              </select>
              <input
                aria-label={`${choice?.label ?? 'Number'} value`}
                aria-invalid={problem ? true : undefined}
                data-value
                className={`${fieldClass} w-28 text-xs`}
                value={row.value}
                placeholder={choice?.unit ? `5 ${choice.unit}` : '5'}
                onChange={(event) => change(index, { value: event.target.value })}
              />
              <span className="text-xs text-ink-muted">{choice?.unit ?? ''}</span>
              <QuietButton
                label={`Remove ${choice?.label ?? 'number'}`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                Remove
              </QuietButton>
            </div>
            {problem ? <p className="text-xs text-danger">{problem.message}</p> : null}
          </div>
        );
      })}
      {rows.length > 0 ? (
        <p className="text-xs text-ink-muted">
          Type another unit if you like (5 mi, 1.5 h); it's converted. Empty a value to remove it.
        </p>
      ) : null}
      <div>
        <QuietButton
          onClick={() => {
            onChange([...rows, { key: nextMetricKey(rows.map((r) => r.key)), value: '' }]);
            setFocusRow(rows.length);
          }}
        >
          Add a number
        </QuietButton>
      </div>
    </div>
  );
}
