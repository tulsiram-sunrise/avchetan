import {
  applyMetricRows,
  type MetricRow,
  type MetricRowProblem,
  metricChoicesFor,
  metricRows,
  nextMetricKey,
} from '@avchetan/core';
import type { Activity } from '@avchetan/db/sqlite';
import { useState } from 'react';
import { useAction } from '../queries/organize';
import { MetricRowsFields } from './metric-rows';
import { ActionError, QuietButton } from './ui';

/**
 * An activity's numbers, one row each: what it is (in words, with its unit) and the value.
 * Typed units are converted (5 mi → 8.05 km). Saving marks the activity *edited* and teaches the
 * AI (docs/product/finding-and-using-data.md#3-editing-an-activitys-numbers).
 */
export function MetricsEditor(props: { activity: Activity; onClose: () => void }) {
  const { activity } = props;
  const edit = useAction('activity.edit');
  const [rows, setRows] = useState<MetricRow[]>(() => {
    const current = metricRows(activity.metrics);
    return current.length > 0 ? current : [{ key: nextMetricKey([]), value: '' }];
  });
  const [problems, setProblems] = useState<MetricRowProblem[]>([]);
  const save = () => {
    const result = applyMetricRows(activity.metrics, rows);
    if (!result.ok) {
      setProblems(result.problems);
      return;
    }
    edit.mutate({ id: activity.id, metrics: result.metrics }, { onSuccess: props.onClose });
  };

  return (
    <form
      aria-label={`Numbers of ${activity.title}`}
      className="flex flex-col gap-2 rounded-lg border border-line p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          props.onClose();
        }
      }}
    >
      <MetricRowsFields
        choices={metricChoicesFor(activity.metrics)}
        rows={rows}
        problems={problems}
        focusFirst
        onChange={(next) => {
          setRows(next);
          setProblems([]);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent disabled:opacity-50"
          disabled={edit.isPending}
        >
          Save
        </button>
        <QuietButton onClick={props.onClose}>Cancel</QuietButton>
      </div>
      <ActionError errors={[edit.error]} />
    </form>
  );
}
