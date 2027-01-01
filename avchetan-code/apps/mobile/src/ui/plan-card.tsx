import {
  durationText,
  planSpan,
  planTimetable,
  readMinutes,
  type TimetableRow,
  tookMinutes,
} from '@avchetan/core';
import { type PlannedItem, planItemDone, planItemTitle } from '@avchetan/db/sqlite';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useDayPlan, usePlanMinute } from '../queries/day-plan';
import { useAction } from '../queries/entries';
import { appTimeZone } from '../services/time-zone';
import { CheckRow } from './check-row';
import { Button, Failure, Field, SectionTitle } from './parts';
import { PlanNotify } from './plan-notify';
import { Text } from './text';
import { useOfferPlanUndo } from './use-undoable-plan';

const openPlan = (day: string, replan = false) =>
  router.push({ pathname: '/plan-day', params: { day, ...(replan ? { replan: '1' } : {}) } });

/**
 * The day's plan, with its routines drawn in and what is on now marked
 * (docs/product/day-planner.md#2-during-the-day), or a button to make one. Days gone by aren't
 * planned.
 */
export function PlanCard({ day, today }: { day: string; today: string }) {
  const query = useDayPlan(day);
  const now = usePlanMinute(day);
  const remove = useAction('plan.remove');
  const offerUndo = useOfferPlanUndo();
  if (!query.data) return null;
  const { plan, hours } = query.data;
  if (!plan || plan.items.length === 0) {
    if (day < today) return null;
    return (
      <View className="flex-row px-4 pt-3">
        <Button
          label={day === today ? 'Plan my day' : 'Plan this day'}
          onPress={() => openPlan(day)}
        />
      </View>
    );
  }
  const done = plan.items.filter(planItemDone).length;
  return (
    <View>
      <SectionTitle title={`Plan · ${done} of ${plan.items.length} done`} />
      {planTimetable(plan, hours.blocked, now).map((row) => (
        <PlanRow
          key={row.kind === 'item' ? row.item.item.id : `${row.routineId}-${row.from}`}
          row={row}
          day={day}
        />
      ))}
      <PlanNotify plan={plan} day={day} today={today} />
      <View className="flex-row flex-wrap gap-2 px-4 pt-2">
        {day === today && done < plan.items.length ? (
          <Button label="Replan from now" onPress={() => openPlan(day, true)} />
        ) : null}
        {day >= today ? <Button label="Change the plan" onPress={() => openPlan(day)} /> : null}
        <Button
          label="Remove plan"
          disabled={remove.isPending}
          onPress={() =>
            remove.mutate(
              { planDate: day },
              { onSuccess: (before) => offerUndo('Plan removed. Its tasks stay.', before) },
            )
          }
        />
      </View>
      <View className="px-4">
        <Failure error={remove.error} />
      </View>
    </View>
  );
}

function PlanRow({ row, day }: { row: TimetableRow<PlannedItem>; day: string }) {
  return (
    <View className="flex-row gap-3 px-4 py-2">
      <View className="w-28">
        <Text font="numbers" className="pt-0.5 text-sm text-inkMuted">
          {planSpan(row)}
        </Text>
        {row.current ? <Text className="text-sm font-semibold text-accent">now</Text> : null}
      </View>
      {row.kind === 'item' ? (
        <PlanCardItem planned={row.item} day={day} overlaps={row.overlaps} />
      ) : (
        <Text className="flex-1 text-sm text-inkMuted">{row.title} · routine</Text>
      )}
    </View>
  );
}

/** One item of a saved plan: done in one tap, and how long it took under it. */
function PlanCardItem(props: { planned: PlannedItem; day: string; overlaps: boolean }) {
  const { planned } = props;
  const setDone = useAction('planItem.setDone');
  const done = planItemDone(planned);
  return (
    <View className="flex-1 gap-1">
      <View className="flex-row">
        <CheckRow
          label={planItemTitle(planned)}
          checked={done}
          done
          disabled={setDone.isPending}
          onToggle={(next) => setDone.mutate({ id: planned.item.id, done: next })}
        >
          {done ? null : (
            <Text className="text-xs text-inkMuted">
              {durationText(planned.item.lengthMin)}
              {props.overlaps ? ' · overlaps' : ''}
            </Text>
          )}
        </CheckRow>
      </View>
      {done ? <Took planned={planned} day={props.day} /> : null}
      <Failure error={setDone.error} />
    </View>
  );
}

/** *took about 1 h 30 min*: a guess until you correct it, and only a correction is kept. */
function Took({ planned, day }: { planned: PlannedItem; day: string }) {
  const setActual = useAction('planItem.setActual');
  const [typed, setTyped] = useState<string | null>(null);
  const { id, actualMin } = planned.item;
  const title = planItemTitle(planned);
  const minutes = tookMinutes(planned, day, appTimeZone());
  if (minutes === null) return null;
  const save = (next: number | null) =>
    setActual.mutate({ id, minutes: next }, { onSuccess: () => setTyped(null) });
  if (typed === null) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Correct how long ${title} took`}
        hitSlop={8}
        onPress={() => setTyped(String(minutes))}
      >
        <Text className="pl-9 text-sm text-inkMuted">
          {actualMin === null ? 'took about' : 'took'} {durationText(minutes)}
        </Text>
      </Pressable>
    );
  }
  const length = readMinutes(typed);
  return (
    <View className="gap-2 pl-9">
      <Field
        label="Minutes it took"
        keyboardType="number-pad"
        value={typed}
        onChangeText={setTyped}
      />
      <View className="flex-row flex-wrap gap-2">
        <Button
          primary
          label="OK"
          disabled={length === null || setActual.isPending}
          onPress={() => length !== null && save(length)}
        />
        {actualMin !== null ? (
          <Button label="Forget this" disabled={setActual.isPending} onPress={() => save(null)} />
        ) : null}
        <Button label="Cancel" onPress={() => setTyped(null)} />
      </View>
      <Failure error={setActual.error} />
    </View>
  );
}
