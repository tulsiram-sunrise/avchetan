import {
  openPlanPage,
  type PlanKind,
  type PlanReading,
  planDayText,
  planPageDays,
  planPageDraft,
  planPageShows,
  readIntoPlanPage,
  settlePlanPage,
  showPlanPageAs,
} from '@avchetan/core';
import { isValidLocalDate, type LocalDate } from '@avchetan/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { usePlanMinute, usePlanSource } from '../src/queries/day-plan';
import { useToday } from '../src/queries/days';
import { useAppLock } from '../src/services/app-lock';
import { keepPlanPage, takeKeptPlanPage } from '../src/stores/plan-page';
import { DayButton } from '../src/ui/day-button';
import { Button, Failure } from '../src/ui/parts';
import { PlanForm } from '../src/ui/plan-form';
import { PlanSchedule } from '../src/ui/plan-schedule';
import { PlanWords } from '../src/ui/plan-words';
import { Text } from '../src/ui/text';

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** The page's state. The app lock takes the screen away; after unlocking it is as it was. */
function usePlanPage(day: string, replan: boolean) {
  const [opened] = useState({ day, replan });
  const [page, setPage] = useState(() => takeKeptPlanPage(opened) ?? openPlanPage(opened.day));
  const latest = useRef(page);
  latest.current = page;
  useEffect(
    () => () => keepPlanPage(opened, latest.current, useAppLock.getState().locked),
    [opened],
  );
  return { page, setPage, opened };
}

/**
 * *Plan my day* (docs/product/day-planner.md), as on the PC: what to do and when you are free,
 * placed as you type. Nothing is saved before **Save**.
 */
export default function PlanDayScreen() {
  const params = useLocalSearchParams<{ day?: string; replan?: string }>();
  const today = useToday();
  const requested = params.day && isValidLocalDate(params.day) ? params.day : today;
  const { page, setPage, opened } = usePlanPage(requested, params.replan === '1');
  const days = planPageDays(page, today);
  const day = days[0] ?? today;
  const source = usePlanSource(days);
  const now = usePlanMinute(day);
  const replanning = opened.replan && day === opened.day;
  if (source.data) {
    const settled = settlePlanPage(page, source.data, replanning ? now : null, {
      today,
      minute: now,
    });
    if (settled !== page) setPage(settled);
  }
  const draft = planPageDraft(page, days);
  const { schedule, inFront } = planPageShows(page);

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerClassName="gap-5 pb-24 pt-4"
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: replanning ? 'Replan from now' : 'Plan my day' }} />
      <PlanDayHeader
        days={days}
        today={today}
        replanning={replanning}
        schedule={inFront}
        onDay={(next) => setPage({ ...page, chosen: [next] })}
      />
      <View className="px-4">
        <PlanWords onRead={(request) => setPage((p) => readIntoPlanPage(p, request))} />
      </View>
      {schedule ? (
        <ScheduleReading
          reading={schedule}
          onShow={(kind) => setPage(showPlanPageAs(page, kind))}
        />
      ) : null}
      {inFront ? null : (
        <>
          <Notes notes={page.notes} error={source.error} />
          {draft && source.data ? (
            <PlanForm
              draft={draft}
              source={source.data}
              now={now}
              replanning={replanning}
              onDraft={(next) => setPage({ ...page, draft: next })}
              onSaved={() => router.navigate({ pathname: '/', params: { day, entry: '' } })}
              onCancel={leave}
            />
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

/** The day, which a routine that repeats doesn't have. */
function PlanDayHeader(props: {
  days: readonly LocalDate[];
  today: LocalDate;
  replanning: boolean;
  schedule: boolean;
  onDay: (day: LocalDate) => void;
}) {
  const { days, today } = props;
  return (
    <>
      {props.schedule ? null : (
        <View className="flex-row items-center gap-3 px-4">
          <Text className="flex-1 text-base text-ink">
            {days.map((each) => planDayText(each, today)).join(' · ')}
          </Text>
          <DayButton
            label="Change day"
            title="Plan which day?"
            first={today}
            selected={days[0] ?? today}
            onPick={props.onDay}
          />
        </View>
      )}
      {props.replanning ? (
        <Text className="px-4 text-sm text-inkMuted">
          What is left goes into the hours that are left. What is done, on now or at a time you set
          stays where it is. Nothing changes until you save.
        </Text>
      ) : null}
    </>
  );
}

/** What to know about the last reading. */
function Notes(props: { notes: readonly string[]; error: unknown }) {
  return (
    <View className="gap-1 px-4">
      {props.notes.map((note) => (
        <Text key={note} className="text-sm text-ink">
          {note}
        </Text>
      ))}
      <Failure error={props.error} />
    </View>
  );
}

/** What was read as a schedule. Hidden, not gone, while the day plan shows: its changes stay. */
function ScheduleReading(props: { reading: PlanReading; onShow: (kind: PlanKind) => void }) {
  const { reading } = props;
  return (
    <>
      <WhichKind shown={reading.shown} onShow={props.onShow} />
      <View style={reading.shown === 'schedule' ? undefined : { display: 'none' }}>
        <PlanSchedule
          // A new reading starts over.
          key={reading.nr}
          request={reading.request}
          onSaved={() => router.replace('/routines')}
          onCancel={leave}
        />
      </View>
    </>
  );
}

/** Says which kind was made of the words, and offers the other (day-planner.md). */
function WhichKind(props: { shown: PlanKind; onShow: (kind: PlanKind) => void }) {
  const schedule = props.shown === 'schedule';
  return (
    <View className="gap-2 px-4">
      <Text className="text-sm text-ink">
        {schedule
          ? 'This was read as a routine that repeats.'
          : 'This was read as a plan for the day shown.'}
      </Text>
      <View className="flex-row">
        <Button
          label={schedule ? 'Plan one day instead' : 'Make a routine that repeats instead'}
          onPress={() => props.onShow(schedule ? 'day_plan' : 'schedule')}
        />
      </View>
    </View>
  );
}
