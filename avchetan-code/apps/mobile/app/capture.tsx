import { type CommandOutcome, captureText, isCommand, rememberCapture } from '@avchetan/core';
import { createLogger, describeError } from '@avchetan/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';
import { useCapture } from '../src/queries/entries';
import { captureSource } from '../src/services/capture';
import { phoneCommandDeps } from '../src/services/commands';
import { takeOpenedPage } from '../src/services/open-places';
import { useServices } from '../src/services-context';
import { clearDraftIf, useDraft } from '../src/stores/draft';
import { usePalette } from '../src/theme/theme';
import { CommandPanel } from '../src/ui/command-panel';
import { CommandResult } from '../src/ui/command-result';
import { Icon } from '../src/ui/icon';
import { Button, Failure, HelpLink } from '../src/ui/parts';
import { Text, TextInput } from '../src/ui/text';
import { useDictation } from '../src/ui/use-dictation';
import { useShortcut } from '../src/ui/use-shortcut';

const log = createLogger('capture');

/**
 * Also opened by `avchetan://capture`, and by a share from another app (`?from=share`, §12 of
 * docs/product/tasks-routines-reminders.md), which arrives as the draft. Saving is local, so it closes at once. Opened from the
 * home-screen widget (`?from=widget`), closing it any way sends the app to the background, so you
 * are back where you were (docs/product/android-widget.md). `&voice=1` (the widget's mic) starts
 * listening at once (docs/product/voice-capture.md#phone).
 */
export default function CaptureScreen() {
  const palette = usePalette();
  const text = useDraft((state) => state.text);
  const setText = useDraft((state) => state.setText);
  const capture = useCapture();
  const services = useServices();
  /** What the last command did, with its Undo, until something new is typed. */
  const [outcome, setOutcome] = useState<CommandOutcome | null>(null);
  const command = isCommand(text);
  const params = useLocalSearchParams<{ from?: string; voice?: string }>();
  const fromWidget = params.from === 'widget';
  // Like the widget, a share goes back to the app it came from once you're done.
  const backToCaller = fromWidget || params.from === 'share';
  const voiceAtOnce = params.voice === '1';
  const cursor = useRef(text.length);
  /** Some of the text was dictated: saved as `mobile_voice`. */
  const [spoken, setSpoken] = useState(false);
  const dictation = useDictation({
    text: () => useDraft.getState().text,
    cursor: () => cursor.current,
    onText: (next) => {
      setText(next);
      cursor.current = next.length;
      setSpoken(true);
    },
  });

  // On unmount (Save, Back or swiping the sheet away). Android's own Back on the root screen,
  // which leaves the app running with the tabs as they were.
  useEffect(() => {
    if (!backToCaller) return;
    // Left over from a command run in the app before.
    takeOpenedPage();
    // A command that opened a page stays in the app.
    return () => {
      if (!takeOpenedPage()) BackHandler.exitApp();
    };
  }, [backToCaller]);

  const startRef = useRef(dictation.start);
  startRef.current = dictation.start;
  const cancelRef = useRef(dictation.cancel);
  cancelRef.current = dictation.cancel;
  useEffect(() => {
    if (voiceAtOnce) startRef.current();
    // Leaving the screen stops listening; what was heard stays in the draft.
    return () => cancelRef.current();
  }, [voiceAtOnce]);

  const source = captureSource({ spoken, from: params.from });
  const shortcut = useShortcut(text, source);

  return (
    <View className="flex-1 gap-2 bg-surfaceRaised p-4">
      <View className="flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={dictation.listening ? 'Stop listening' : 'Say it instead of typing'}
          onPress={dictation.listening ? dictation.stop : dictation.start}
          className={`rounded-full px-3 py-2 ${dictation.listening ? '' : 'border border-line'}`}
          // NativeWind drops the opacity of a theme colour (bg-danger/20 draws nothing on Android).
          style={dictation.listening ? { backgroundColor: `${palette.danger}33` } : undefined}
        >
          {dictation.listening ? (
            <View className="flex-row items-center gap-1.5">
              <Icon name="stop" size={18} color={palette.danger} />
              <Text className="text-base text-danger">Listening…</Text>
            </View>
          ) : (
            <Icon name="mic" size={22} color={palette.ink} />
          )}
        </Pressable>
        {command ? null : (
          <Button
            primary
            label="Save"
            disabled={!text.trim() || capture.isPending}
            onPress={() => {
              if (dictation.listening) dictation.stop();
              capture.mutate(
                // `//note` saves `/note`.
                { text: captureText(text), source, plain: shortcut.plain },
                {
                  onSuccess: (rawLog) => {
                    // So `/undo` can take it back (command-mode.md).
                    rememberCapture(phoneCommandDeps(services), rawLog);
                    if (backToCaller) {
                      log.info('capture from outside the app', {
                        id: rawLog.id,
                        from: params.from,
                      });
                    }
                    setText('');
                    router.back();
                  },
                },
              );
            }}
          />
        )}
      </View>
      {/* Scrolls when long (many commands, a list shown), so the box below keeps its room. */}
      <ScrollView
        className="shrink grow-0"
        contentContainerClassName="gap-2"
        keyboardShouldPersistTaps="handled"
      >
        {command ? (
          <CommandPanel
            text={text}
            setText={setText}
            onOutcome={(next, ranOn) => {
              if (clearDraftIf(ranOn)) setSpoken(false);
              setOutcome(next);
            }}
          />
        ) : null}
        {outcome ? <CommandResult outcome={outcome} onOutcome={setOutcome} /> : null}
        {shortcut.line}
      </ScrollView>
      <Failure error={capture.error} />
      {dictation.error ? (
        <Text accessibilityRole="alert" className="text-sm text-danger">
          {describeError({ code: dictation.error, message: 'Voice didn’t work this time' }).message}
          . <HelpLink code={dictation.error} />
        </Text>
      ) : dictation.heardNothing ? (
        <Text className="text-sm text-inkMuted">
          Didn’t hear anything. Tap the mic and try again.
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel="New entry"
        autoFocus={!voiceAtOnce}
        multiline
        className="min-h-24 flex-1 text-base text-ink"
        placeholder={
          dictation.listening ? 'Listening…' : "What's on your mind? (/done marks a task done)"
        }
        placeholderTextColor={palette.inkMuted}
        textAlignVertical="top"
        value={text}
        onChangeText={(next) => {
          setText(next);
          setOutcome(null);
          if (!next) setSpoken(false);
        }}
        onSelectionChange={(event) => {
          cursor.current = event.nativeEvent.selection.start;
        }}
      />
    </View>
  );
}
