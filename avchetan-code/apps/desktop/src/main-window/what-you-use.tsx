import type { UsageSection } from '@avchetan/core';
import { useState } from 'react';
import {
  useClearUsage,
  useSetUsageCounting,
  useUsageCounting,
  useWhatYouUse,
} from '../queries/usage';
import { AskFirst } from './buttons';
import { ActionError, QuietButton } from './ui';

const number = new Intl.NumberFormat();

/** Settings → General → About → **What you use** (docs/product/simpler-v0.13.0.md §9). */
export function WhatYouUse() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <QuietButton expanded={open} onClick={() => setOpen(!open)}>
          What you use
        </QuietButton>
      </div>
      {open ? <UsagePanel /> : null}
    </div>
  );
}

function UsagePanel() {
  const shown = useWhatYouUse();
  const clear = useClearUsage();
  return (
    <section aria-label="What you use" className="flex max-w-md flex-col gap-3 panel p-3">
      <p className="text-sm text-ink-muted">
        The last 30 days on this PC. These counts stay here: they are never synced, sent or
        exported.
      </p>
      {shown.data?.map((section) => (
        <UsageTable key={section.title} section={section} />
      ))}
      <CountSwitch />
      <div>
        <AskFirst
          button="Clear"
          label="Clear the counts"
          question="Forget the pages and commands counted on this PC? Your entries stay."
          action="Clear the counts"
          disabled={clear.isPending}
          onConfirm={() => clear.mutate()}
        />
      </div>
      <ActionError errors={[shown.error, clear.error]} />
    </section>
  );
}

function UsageTable({ section }: { section: UsageSection }) {
  const { title, rows, unused } = section;
  return (
    <div>
      <h3 className="text-sm font-medium">{title}</h3>
      <dl className="text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between py-0.5">
            <dt>{row.label}</dt>
            <dd className="font-numbers tabular-nums">{number.format(row.count)}</dd>
          </div>
        ))}
      </dl>
      {unused.length > 0 ? (
        <p className="text-sm text-ink-muted">Not used: {unused.join(', ')}</p>
      ) : null}
    </div>
  );
}

function CountSwitch() {
  const setting = useUsageCounting();
  const change = useSetUsageCounting();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={(change.isPending ? change.variables : setting.data) ?? true}
          disabled={!setting.isSuccess || change.isPending}
          onChange={(event) => change.mutate(event.target.checked)}
        />
        Count what I use
      </label>
      <p className="text-sm text-ink-muted">
        Counts the pages you open and the commands you use, by name only, and keeps them for 90
        days. Off, nothing more is counted.
      </p>
      <ActionError errors={[change.error]} />
    </div>
  );
}
