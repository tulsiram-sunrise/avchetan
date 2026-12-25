import { MIN_RECOGNITION_WORD, parseRecognitionWords, recognitionWordsOf } from '@avchetan/core';
import { useState } from 'react';
import { View } from 'react-native';
import { useContextRules } from '../queries/collections';
import { useAction } from '../queries/entries';
import { Button, Failure, Field } from './parts';
import { Text } from './text';

/**
 * **Recognised by** on a project's page (docs/product/screen-time-projects.md §2). The PC uses
 * the words for entries and screen time; they sync like the rest of its rules.
 */
export function RecognitionWordsField(props: { projectId: string; projectName: string }) {
  const rules = useContextRules();
  const save = useAction('project.setRecognitionWords');
  const [draft, setDraft] = useState<string | null>(null);
  const words = recognitionWordsOf(rules.data ?? [], props.projectId);
  const changed = draft !== null && parseRecognitionWords(draft).join('\n') !== words.join('\n');

  return (
    <View className="gap-2 px-4 pb-2">
      <Field
        label="Recognised by"
        placeholder="Words in a window title, separated by commas"
        value={draft ?? words.join(', ')}
        onChangeText={setDraft}
      />
      <Text className="text-xs text-inkMuted">
        On the PC, a window whose title has one of these words counts for {props.projectName}, in
        any app. At least {MIN_RECOGNITION_WORD} characters, case ignored.
      </Text>
      {draft !== null ? (
        <View className="flex-row gap-2">
          <Button
            label="Save"
            primary
            accessibilityLabel={`Save the words that recognise ${props.projectName}`}
            disabled={!changed || save.isPending}
            onPress={() =>
              save.mutate(
                { projectId: props.projectId, words: parseRecognitionWords(draft) },
                { onSuccess: () => setDraft(null) },
              )
            }
          />
          <Button label="Cancel" onPress={() => setDraft(null)} />
        </View>
      ) : null}
      <Failure error={save.error} />
    </View>
  );
}
