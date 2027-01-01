import { type PlanRequest, readPlanWords } from '@avchetan/core';
import { MAX_PLAN_CHARS } from '@avchetan/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { openGuidePage } from '../help';
import { useToday } from '../queries/days';
import { useAppLock } from '../services/app-lock';
import { useServices } from '../services-context';
import { takePlanWords, usePlanWords } from '../stores/plan-page';
import { Button, Failure, Field } from './parts';
import { Text } from './text';

/**
 * Say it in your own words: the AI reads them into the plan below, which nothing saves yet
 * (docs/product/day-planner.md#5-what-the-ai-sees). Without a model the rest of the page works.
 */
export function PlanWords(props: { onRead: (request: PlanRequest) => void }) {
  const { device } = useServices();
  const today = useToday();
  const waiting = usePlanWords((state) => state.words);
  const [text, setText] = useState('');
  const ask = useMutation({
    mutationFn: (typed: string) => readPlanWords(device, typed, today),
  });
  // Given to `mutate`, not above: only the newest words' answer counts. An error keeps them.
  const read = (typed: string) => {
    Keyboard.dismiss();
    ask.mutate(typed, {
      onSuccess: (request) => {
        setText('');
        props.onRead(request);
      },
    });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each `/plan`
  useEffect(() => {
    const typed = waiting === null ? '' : (takePlanWords() ?? '').trim();
    if (!typed) return;
    setText(typed);
    read(typed);
  }, [waiting]);

  // The app lock takes the screen away: words still being read are read again after unlocking.
  const reading = useRef<string | null>(null);
  reading.current = ask.isPending ? text : null;
  useEffect(
    () => () => {
      if (reading.current && useAppLock.getState().locked) {
        usePlanWords.setState({ words: reading.current });
      }
    },
    [],
  );

  return (
    <View className="gap-2">
      <Field
        label="Say what you have to do and when you are free"
        multiline
        autoCapitalize="sentences"
        autoCorrect
        maxLength={MAX_PLAN_CHARS}
        placeholder="Free 10 to 6: report 2h, gym, call the bank"
        editable={!ask.isPending}
        value={text}
        onChangeText={(next) => {
          setText(next);
          ask.reset();
        }}
      />
      <View className="flex-row">
        <Button
          primary
          label={ask.isPending ? 'Reading…' : 'Read it'}
          disabled={ask.isPending || !text.trim()}
          onPress={() => read(text.trim())}
        />
      </View>
      <Text accessibilityLiveRegion="polite" className="text-xs text-inkMuted">
        {ask.isPending
          ? 'The AI is reading this. A model on your own PC can take a minute.'
          : 'The AI sees only these words and today’s date. Or add things one by one, with no AI.'}{' '}
        <Text
          accessibilityRole="link"
          className="text-accent underline"
          onPress={() => void openGuidePage('day-planner#examples-to-copy').catch(() => undefined)}
        >
          Examples to copy
        </Text>
      </Text>
      <Failure error={ask.error} />
    </View>
  );
}
