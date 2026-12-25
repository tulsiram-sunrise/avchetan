import {
  ANSWER_PART_HEADINGS,
  type AnswerPartKind,
  entriesSinceBrief,
  ON_SCREEN_HEADING,
  parseBriefNotes,
} from '@avchetan/core';
import type { Activity, PromiseItem, Task } from '@avchetan/db/sqlite';
import { addDays, describeError, formatMadeAt } from '@avchetan/shared';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import {
  useBriefAvailable,
  useBriefFailure,
  useBriefMaking,
  useBriefSettings,
  useChooseReminder,
  useDailyBrief,
  useMakeBrief,
  useReminderChoice,
  useRolledOver,
} from '../queries/brief';
import { useDayEntries } from '../queries/days';
import { useWaitingDue } from '../queries/people';
import { useEditTask } from '../queries/writes';
import { appTimeZone } from '../services/time-zone';
import { Button, Failure, HelpLink } from './parts';
import { shortDay } from './task-promises';
import { Text } from './text';

/**
 * The daily brief at the top of a day (docs/product/daily-brief.md), or the summary line with a
 * way to make it, and once, the offer of an evening reminder.
 */
export function DailyBrief(props: {
  day: string;
  today: string;
  hasEntries: boolean;
  summary: ReactNode;
}) {
  const { day, today } = props;
  const brief = useDailyBrief(day);
  const making = useBriefMaking(day);

  if (brief.data) return <BriefCard brief={brief.data} day={day} today={today} making={making} />;
  if (day > today || !props.hasEntries) return props.summary;
  return (
    <View className="gap-2">
      {props.summary}
      <NoBriefYet day={day} today={today} making={making} />
      {day === today ? <ReminderOffer /> : null}
    </View>
  );
}

function FailedBrief({ day }: { day: string }) {
  const failure = useBriefFailure();
  const failed = failure.data?.day === day ? failure.data : null;
  if (!failed) return null;
  return (
    <Text accessibilityRole="alert" className="text-sm text-danger">
      Couldn't make the brief: {describeError(failed).message}. <HelpLink code={failed.code} />
    </Text>
  );
}

function NoBriefYet(props: { day: string; today: string; making: boolean }) {
  const available = useBriefAvailable();
  const make = useMakeBrief();

  if (props.making || make.isPending) {
    return <Text className="text-sm text-inkMuted">Making the daily brief…</Text>;
  }
  if (available.data === false) {
    return (
      <Text className="text-sm text-inkMuted">
        The daily brief needs a model for answers. Choose one in More → AI models.
      </Text>
    );
  }
  return (
    <View className="items-start gap-2">
      <FailedBrief day={props.day} />
      <Button
        label={props.day === props.today ? 'Make the brief now' : 'Make a brief'}
        onPress={() => make.mutate(props.day)}
      />
    </View>
  );
}

/** Asked once, on a day with entries: Android 13+ needs permission for notifications. */
function ReminderOffer() {
  const choice = useReminderChoice();
  const settings = useBriefSettings();
  const choose = useChooseReminder();
  if (!choice.isSuccess || choice.data !== null || !settings.data?.enabled) return null;
  return (
    <View className="gap-2 rounded-lg border border-line bg-surfaceRaised p-3">
      <Text className="text-sm text-ink">
        Get a reminder at {settings.data.time} when your day's brief is ready?
      </Text>
      <View className="flex-row gap-2">
        <Button primary label="Turn on" onPress={() => choose.mutate(true)} />
        <Button label="Not now" onPress={() => choose.mutate(false)} />
      </View>
      <Failure error={choose.error} />
    </View>
  );
}

function BriefCard(props: { brief: Activity; day: string; today: string; making: boolean }) {
  const text = parseBriefNotes(props.brief.notes);
  const rolledOver = useRolledOver(props.day);
  const waitingDue = useWaitingDue(props.day);
  const make = useMakeBrief();
  const entries = useDayEntries(props.day);
  const since = entries.data ? entriesSinceBrief(entries.data, props.brief) : 0;
  const tasks = rolledOver.data ?? [];
  const waiting = waitingDue.data ?? [];
  const behind = tasks.length > 0 || waiting.length > 0;
  const bullets: { key: string; content: ReactNode; mark?: BriefMark }[] =
    'lines' in text
      ? text.lines.map((line, index) => ({ key: `line-${index}`, content: line }))
      : [
          { key: 'well', mark: 'well', content: text.wentWell },
          {
            key: 'attention',
            mark: 'attention',
            // What is behind belongs here too, even when the model found nothing to say (§10).
            content:
              text.needsAttention || behind ? (
                <View className="gap-1">
                  {text.needsAttention ? (
                    <Text className="text-sm text-ink">{text.needsAttention}</Text>
                  ) : null}
                  {behind ? (
                    <RolledOver tasks={tasks} waiting={waiting} today={props.today} />
                  ) : null}
                </View>
              ) : null,
          },
        ];
  // The model's own reading, apart from what the day's entries say (v0.7.0 Day 5).
  const reading = 'lines' in text ? null : text.observation;

  return (
    <View
      accessibilityLabel="Daily brief"
      className="gap-2 rounded-lg border border-line bg-surfaceRaised p-3"
    >
      <Text className="text-xs font-semibold uppercase tracking-wide text-inkMuted">
        Daily brief · {formatMadeAt(props.brief.updatedAt, props.day, appTimeZone())}
      </Text>
      {'lines' in text ? null : <PartHeading kind="you_wrote" />}
      {bullets.map(({ key, content, mark }) => {
        if (content === null) return null;
        const marked = mark ? BRIEF_MARKS[mark] : null;
        const body =
          typeof content === 'string' ? (
            <Text className="text-sm text-ink">{content}</Text>
          ) : (
            content
          );
        return (
          <View key={key} className="flex-row gap-2">
            <Text
              importantForAccessibility="no"
              accessibilityElementsHidden
              className={
                marked ? `w-3 text-center text-sm font-bold ${marked.tone}` : 'text-sm text-ink'
              }
            >
              {marked ? marked.symbol : '•'}
            </Text>
            <View className="flex-1 gap-0.5">
              {marked ? (
                <Text className="text-sm font-semibold text-ink">{marked.label}</Text>
              ) : null}
              {body}
            </View>
          </View>
        );
      })}
      {reading ? (
        <>
          <PartHeading kind="looks_like" />
          <Text className="text-sm text-ink">{reading}</Text>
        </>
      ) : null}
      {/* Counted by the app, not written and not the model's reading (v0.8.0 Day 8). */}
      {'lines' in text || !text.onScreen ? null : (
        <>
          <Text accessibilityRole="header" className="text-xs font-semibold text-inkMuted">
            {ON_SCREEN_HEADING}
          </Text>
          <Text className="text-sm text-ink">{text.onScreen}</Text>
        </>
      )}
      <View className="items-start gap-2">
        <FailedBrief day={props.day} />
        {since > 0 && !props.making && !make.isPending ? (
          <Text className="text-sm text-inkMuted">
            {since === 1
              ? '1 new entry since this brief.'
              : `${since} new entries since this brief.`}
          </Text>
        ) : null}
        {props.making || make.isPending ? (
          <Text className="text-sm text-inkMuted">Making it again…</Text>
        ) : (
          <Button label="Make it again" onPress={() => make.mutate(props.day)} />
        )}
      </View>
    </View>
  );
}

/** "You wrote" or "It looks like" over a part of the brief or the week, as in Ask (v0.7.0). */
export function PartHeading(props: { kind: AnswerPartKind }) {
  return (
    <Text accessibilityRole="header" className="text-xs font-semibold text-inkMuted">
      {ANSWER_PART_HEADINGS[props.kind]}
    </Text>
  );
}

type BriefMark = 'well' | 'attention';

/** The brief's first two lines, each with a mark and a colour (§10); the label carries the meaning. */
const BRIEF_MARKS: Record<BriefMark, { symbol: string; label: string; tone: string }> = {
  well: { symbol: '✓', label: 'Went well', tone: 'text-ok' },
  attention: { symbol: '!', label: 'Needs attention', tone: 'text-warn' },
};

function RolledOver(props: { tasks: Task[]; waiting: PromiseItem[]; today: string }) {
  const edit = useEditTask();
  const tomorrow = addDays(props.today, 1);
  return (
    <View className="gap-2">
      {props.tasks.length > 0 ? (
        <Text className="text-sm text-ink">
          {props.tasks.length === 1
            ? '1 task rolled over:'
            : `${props.tasks.length} tasks rolled over:`}
        </Text>
      ) : null}
      {props.tasks.map((task) => (
        <View key={task.id} className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-ink">{task.title}</Text>
          <Button
            label="Move to tomorrow"
            disabled={edit.isPending}
            onPress={() => edit.mutate({ id: task.id, title: task.title, dueDate: tomorrow })}
          />
        </View>
      ))}
      {props.waiting.map(({ task, entity }) => (
        <View key={task.id} className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-ink">
            Waiting on {entity.name}: {task.title}
            {task.dueDate ? ` (due ${shortDay(task.dueDate, props.today)})` : ''}
          </Text>
          <Button
            label="Remind me tomorrow"
            disabled={edit.isPending}
            onPress={() => edit.mutate({ id: task.id, title: task.title, dueDate: tomorrow })}
          />
        </View>
      ))}
      <Failure error={edit.error} />
    </View>
  );
}
