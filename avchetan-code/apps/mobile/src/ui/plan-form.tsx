import {
  addTyped,
  changeDay,
  changeItem,
  type DraftDayView,
  draftToSave,
  offeredTasks,
  type PlanDraft,
  type PlanSource,
  tickOffered,
  viewDraft,
  type WriteArgs,
} from '@avchetan/core';
import { daysBetween, formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { useAction } from '../queries/entries';
import { Button, Chip, Failure } from './parts';
import { PlanAdd } from './plan-add';
import { hoursKey, PlanHoursList } from './plan-hours';
import { PlanOffers } from './plan-offers';
import { PlanPreview } from './plan-preview';
import { PlanLater } from './plan-unplaced';
import { Text } from './text';
import { useOfferPlanUndo } from './use-undoable-plan';

const DAY_MIN = 24 * 60;

/** Whether what was opened for changes is still there: a new reading can take it away. */
const isThere = (views: readonly DraftDayView[], key: string) =>
  views.some(
    ({ day, rows, unplaced }) =>
      day.freeHours.some((_, index) => hoursKey(day.date, index) === key) ||
      rows.some((row) => row.kind === 'item' && !row.item.done && row.item.key === key) ||
      unplaced.some((item) => item.key === key),
  );

/** Everything about a draft that is read: adding, free hours, due tasks, the preview and Save. */
export function PlanForm(props: {
  draft: PlanDraft;
  source: PlanSource;
  /** The minute it is in the first day's plan. */
  now: number;
  replanning: boolean;
  onDraft: (next: PlanDraft) => void;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { draft, source, onDraft } = props;
  const { days } = draft;
  const first = days[0];
  const last = days.at(-1);
  /** The one thing open for changes, so Save never leaves out what was typed in it. */
  const [opened, setEditing] = useState<string | null>(null);
  const save = useAction('plan.save');
  const offerUndo = useOfferPlanUndo();
  if (!first || !last) return null;
  const nows = days.map(({ date }) => props.now - daysBetween(first.date, date) * DAY_MIN);
  const view = viewDraft(draft, source, nows);
  const editing = opened !== null && isThere(view.days, opened) ? opened : null;
  const toSave = draftToSave(view);
  const several = days.length > 1;
  const nameOf = (date: string) =>
    formatLocalDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
  const run = (args: WriteArgs<'plan.save'>) =>
    save.mutate(args, {
      onSuccess: (before) => {
        offerUndo('Plan saved', before);
        props.onSaved();
      },
    });
  return (
    <>
      {days.map(({ date, plan, replace }, index) =>
        plan && plan.items.length > 0 && !props.replanning ? (
          <ExistingPlan
            key={date}
            title={several ? `${nameOf(date)} already has a plan` : 'This day already has a plan'}
            replace={replace}
            onReplace={(next) => onDraft(changeDay(draft, index, { replace: next }))}
          />
        ) : null,
      )}
      <View className="px-4">
        <PlanAdd
          freeHours={first.freeHours}
          days={several ? days.map(({ date }) => nameOf(date)) : []}
          onAdd={(item) => {
            const added = addTyped(draft, source, item);
            onDraft(added.draft);
            return added.note;
          }}
        />
      </View>
      {days.map((day, index) => (
        <PlanHoursList
          key={day.date}
          day={day}
          name={several ? nameOf(day.date) : undefined}
          editing={editing}
          onEditing={setEditing}
          onChange={(freeHours) =>
            onDraft(changeDay(draft, index, { freeHours, hoursFrom: 'given' }))
          }
        />
      ))}
      <PlanOffers
        day={last.date}
        offers={offeredTasks(draft, source)}
        onTick={(task, ticked) => onDraft(tickOffered(draft, source, task, ticked))}
      />
      {view.days.map((each, index) => (
        <PlanPreview
          key={each.day.date}
          draft={draft}
          source={source}
          nows={nows}
          index={index}
          view={each}
          name={several ? nameOf(each.day.date) : undefined}
          editing={editing}
          onEditing={setEditing}
          onDraft={onDraft}
        />
      ))}
      <PlanLater
        items={view.later}
        onBack={(key) => onDraft(changeItem(draft, key, { later: null }))}
      />
      <SaveBar
        disabled={!toSave || save.isPending}
        editing={editing !== null}
        error={save.error}
        onSave={() => toSave && run(toSave)}
        onCancel={props.onCancel}
      />
    </>
  );
}

/** Save and Cancel under a plan or a schedule. */
export function SaveBar(props: {
  disabled: boolean;
  /** Something above is open for changes; it has to be closed first. */
  editing: boolean;
  error: unknown;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <View className="gap-2 px-4">
      <Failure error={props.error} />
      <View className="flex-row gap-2">
        <Button
          primary
          label="Save"
          disabled={props.disabled || props.editing}
          onPress={props.onSave}
        />
        <Button label="Cancel" onPress={props.onCancel} />
      </View>
      {props.editing ? (
        <Text className="text-xs text-inkMuted">Finish what you are changing first.</Text>
      ) : null}
    </View>
  );
}

/** The day has a plan already: new things go around it, or take its place. */
function ExistingPlan(props: {
  title: string;
  replace: boolean;
  onReplace: (replace: boolean) => void;
}) {
  return (
    <View className="gap-2 px-4">
      <Text className="text-sm font-medium text-ink">{props.title}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Chip
          label="Add to it"
          menu={false}
          active={!props.replace}
          onPress={() => props.onReplace(false)}
        />
        <Chip
          label="Replace it"
          menu={false}
          active={props.replace}
          onPress={() => props.onReplace(true)}
        />
      </View>
      {props.replace ? (
        <Text className="text-xs text-inkMuted">
          What is done stays in the plan, and your tasks stay.
        </Text>
      ) : null}
    </View>
  );
}
