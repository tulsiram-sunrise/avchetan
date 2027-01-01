import { clipboardOf, keptOnReorganize, windowContextOf } from '@avchetan/core';
import type { RawLog } from '@avchetan/db/sqlite';
import { describeError, formatDay, formatTime, parseLastError } from '@avchetan/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLogDetail } from '../../src/queries/entries';
import { useSetPrivacy } from '../../src/queries/private';
import { deleteEntryNow, useEditLog, useRequeueLog } from '../../src/queries/writes';
import { useServices } from '../../src/services-context';
import { ActivityItem } from '../../src/ui/entry-activity';
import { Button, Failure, Field, HelpLink } from '../../src/ui/parts';
import { privatePrefix, WaitsForLocalAi } from '../../src/ui/private-mark';
import { retryNote, willRetry } from '../../src/ui/retry-note';
import { StatusBadge } from '../../src/ui/status-badge';
import { TaskRow } from '../../src/ui/task-row';
import { Text } from '../../src/ui/text';
import { useUndo } from '../../src/ui/undo-bar';

function LastError({ rawLog }: { rawLog: RawLog }) {
  if (!rawLog.lastError) return null;
  const stored = parseLastError(rawLog.lastError);
  const { code } = stored;
  const { message } = describeError(stored);
  if (willRetry(rawLog)) {
    return (
      <Text className="text-sm text-inkMuted">
        {retryNote(rawLog)}. Last try: {message}. <HelpLink code={code} />
      </Text>
    );
  }
  return (
    <Text accessibilityRole="alert" className="text-sm text-danger">
      {message}. <HelpLink code={code} />
    </Text>
  );
}

/** `kept`: the line saying what Organize again leaves alone (`keptOnReorganize`). */
function EntryActions({ rawLog, kept }: { rawLog: RawLog; kept: string | null }) {
  const [text, setText] = useState<string | null>(null);
  const requeue = useRequeueLog();
  const edit = useEditLog();
  const services = useServices();
  const undo = useUndo();
  const setPrivacy = useSetPrivacy();
  const [confirmPrivate, setConfirmPrivate] = useState(false);
  const busy = requeue.isPending || edit.isPending || setPrivacy.isPending;
  const isPrivate = rawLog.privacy !== 'normal';

  return (
    <View className="gap-3">
      {text === null ? (
        <View className="flex-row flex-wrap gap-2">
          <Button
            label={rawLog.status === 'processed' ? 'Organize again' : 'Organize now'}
            disabled={busy}
            onPress={() => requeue.mutate(rawLog.id)}
          />
          <Button label="Edit text" disabled={busy} onPress={() => setText(rawLog.content)} />
          {isPrivate ? (
            <Button
              label="Make normal"
              disabled={busy}
              onPress={() => setPrivacy.mutate({ id: rawLog.id, privacy: 'normal' })}
            />
          ) : (
            <Button
              label="Make private"
              disabled={busy || confirmPrivate}
              onPress={() => setConfirmPrivate(true)}
            />
          )}
          <Button
            danger="plain"
            label="Delete entry"
            disabled={busy}
            onPress={() => {
              undo.offer({
                key: rawLog.id,
                message: 'Entry deleted.',
                commit: () => deleteEntryNow(services, rawLog.id),
              });
              router.back();
            }}
          />
        </View>
      ) : (
        <>
          <Field
            label="Entry text"
            multiline
            autoCapitalize="sentences"
            autoCorrect
            value={text}
            onChangeText={setText}
          />
          <View className="flex-row flex-wrap gap-2">
            <Button
              primary
              label="Save and organize again"
              disabled={busy || !text.trim() || text === rawLog.content}
              onPress={() =>
                edit.mutate(
                  { id: rawLog.id, content: text },
                  // An edit is a new entry that replaces this one.
                  { onSuccess: (next) => router.replace(`/log/${next.id}`) },
                )
              }
            />
            <Button label="Cancel" onPress={() => setText(null)} />
          </View>
        </>
      )}
      {kept && text === null ? <Text className="text-xs text-inkMuted">{kept}</Text> : null}
      {confirmPrivate && !isPrivate ? (
        <View className="gap-2">
          <Text className="text-sm text-ink">
            From now on only a local AI reads this entry. Anything a cloud AI already made from it
            stays.
          </Text>
          <View className="flex-row gap-2">
            <Button
              primary
              label="Make it private"
              disabled={busy}
              onPress={() =>
                setPrivacy.mutate(
                  { id: rawLog.id, privacy: 'local_only' },
                  { onSettled: () => setConfirmPrivate(false) },
                )
              }
            />
            <Button label="Cancel" onPress={() => setConfirmPrivate(false)} />
          </View>
        </View>
      ) : null}
      <Failure error={requeue.error ?? edit.error ?? setPrivacy.error} />
    </View>
  );
}

export default function LogScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const detail = useLogDetail(id);

  if (detail.isSuccess && !detail.data) {
    return (
      <View className="flex-1 items-center justify-center bg-surface p-6">
        <Text className="text-sm text-inkMuted">This entry was deleted.</Text>
      </View>
    );
  }
  if (detail.isError) {
    return (
      <View className="flex-1 gap-3 bg-surface p-6">
        <Text className="text-sm text-ink">Couldn't open this entry.</Text>
        <Failure error={detail.error} />
        <Button label="Try again" onPress={() => void detail.refetch()} />
      </View>
    );
  }
  if (!detail.data) return <View className="flex-1 bg-surface" />;
  const { rawLog, activities, tasks } = detail.data;

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerClassName="gap-4 p-4"
      keyboardShouldPersistTaps="handled"
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-xs text-inkMuted">
          {formatDay(rawLog.capturedAt)}, {formatTime(rawLog.capturedAt)}
        </Text>
        <StatusBadge status={rawLog.status} />
      </View>
      <Text className="text-base text-ink">
        {privatePrefix(rawLog)}
        {rawLog.content}
      </Text>
      <WaitsForLocalAi rawLog={rawLog} />
      <WindowLine context={rawLog.context} />
      <ClipboardText context={rawLog.context} />
      <LastError rawLog={rawLog} />
      <EntryActions rawLog={rawLog} kept={keptOnReorganize({ activities, tasks })} />
      {activities.length > 0 ? (
        <View>
          <Text className="pb-1 text-xs font-semibold uppercase text-inkMuted">Activities</Text>
          {activities.map((activity) => (
            <ActivityItem key={activity.id} activity={activity} />
          ))}
        </View>
      ) : null}
      {tasks.length > 0 ? (
        <View>
          <Text className="pb-1 text-xs font-semibold uppercase text-inkMuted">Tasks</Text>
          {/* Tap a task to edit or delete it, as in Days. */}
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The PC window the entry was typed over (docs/product/window-context.md). */
function WindowLine({ context }: { context: Record<string, unknown> }) {
  const window = windowContextOf(context);
  if (!window) return null;
  return (
    <Text className="text-xs text-inkMuted">
      Typed on the PC over {window.app_name}
      {window.window_title ? `: ${window.window_title}` : ''}
    </Text>
  );
}

/** Text copied on the PC with clipboard snap; long-press to copy (docs/product/clipboard-snap.md). */
function ClipboardText({ context }: { context: Record<string, unknown> }) {
  const copied = clipboardOf(context);
  if (!copied) return null;
  return (
    <View className="gap-1">
      <Text className="text-xs text-inkMuted">With clipboard</Text>
      <Text
        selectable
        className="rounded border border-line bg-surfaceRaised p-2 font-mono text-xs text-ink"
      >
        {copied.text}
        {copied.cut ? '\n… (cut to 4 KB)' : ''}
      </Text>
    </View>
  );
}
