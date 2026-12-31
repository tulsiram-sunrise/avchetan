import { formatDay } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { OldHubData } from '../native/hub';
import { useServices } from '../services-context';
import { ActionError, dangerSmallClass, QuietButton } from './ui';

export const OLD_HUB_DATA_KEY = ['native', 'hub-old-data'] as const;

export function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function OldDataRow(props: { old: OldHubData }) {
  const { old } = props;
  const { hub } = useServices().platform;
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const day = formatDay(old.movedAt);
  const remove = useMutation({
    mutationFn: () => hub.deleteOldData(old.name),
    onSettled: () => queryClient.invalidateQueries({ queryKey: OLD_HUB_DATA_KEY }),
  });
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span>
          {day}, {megabytes(old.sizeBytes)}, {old.encrypted ? 'encrypted' : 'not encrypted'}
        </span>
        {confirming ? (
          <>
            <button
              type="button"
              className={dangerSmallClass}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? 'Deleting…' : 'Delete for good'}
            </button>
            <QuietButton focusOnShow onClick={() => setConfirming(false)}>
              Cancel
            </QuietButton>
          </>
        ) : (
          <QuietButton
            label={`Delete the hub data kept on ${day}`}
            onClick={() => setConfirming(true)}
          >
            Delete…
          </QuietButton>
        )}
      </div>
      <ActionError errors={[remove.error]} />
    </li>
  );
}

/** What the hub held before each restore: kept until the user deletes it. */
export function HubOldData() {
  const { hub } = useServices().platform;
  const old = useQuery({ queryKey: OLD_HUB_DATA_KEY, queryFn: () => hub.listOldData() });
  if (!old.data?.length) return <ActionError errors={[old.error]} />;
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">Data kept from before a restore</p>
      <p className="text-ink-muted">
        Delete it once the hub has everything you need.
        {old.data.some((each) => !each.encrypted)
          ? ' Anyone who can open this PC’s disk can read a copy that is not encrypted.'
          : ''}
      </p>
      <ul className="flex flex-col gap-1">
        {old.data.map((each) => (
          <OldDataRow key={each.name} old={each} />
        ))}
      </ul>
    </div>
  );
}
