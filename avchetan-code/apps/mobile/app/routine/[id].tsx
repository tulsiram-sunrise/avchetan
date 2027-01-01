import { type Routine, routineRule } from '@avchetan/db/sqlite';
import { createLogger } from '@avchetan/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useToday } from '../../src/queries/days';
import {
  deleteRoutineNow,
  useCreateRoutine,
  usePauseRoutine,
  useResumeRoutine,
  useRoutine,
  useUpdateRoutine,
} from '../../src/queries/routines';
import { useServices } from '../../src/services-context';
import { Button, Failure } from '../../src/ui/parts';
import { RoutineFieldsForm, routineFieldsOf } from '../../src/ui/routine-fields';
import { Text } from '../../src/ui/text';
import { useUndo } from '../../src/ui/undo-bar';

const log = createLogger('routines');

/** Add (`/routine/new`) or edit a routine, with pause and delete. */
export default function RoutineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const routine = useRoutine(isNew ? null : (id ?? null));
  if (!isNew && !routine.isSuccess) {
    return (
      <View className="flex-1 bg-surface p-4">
        <Failure error={routine.error} />
      </View>
    );
  }
  if (!isNew && !routine.data) {
    return (
      <View className="flex-1 bg-surface p-4">
        <Text className="text-sm text-inkMuted">This routine was deleted.</Text>
      </View>
    );
  }
  return <RoutineForm routine={routine.data ?? null} />;
}

function RoutineForm(props: { routine: Routine | null }) {
  const { routine } = props;
  const services = useServices();
  const today = useToday();
  const undo = useUndo();
  const create = useCreateRoutine();
  const update = useUpdateRoutine();
  const pause = usePauseRoutine();
  const resume = useResumeRoutine();
  const readable = routine === null || routineRule(routine) !== null;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/routines'));

  const remove = () => {
    if (!routine) return;
    undo.offer({
      key: routine.id,
      message: 'Routine deleted.',
      commit: () =>
        deleteRoutineNow(services, routine.id).catch(() =>
          log.warn('could not delete a routine', { routineId: routine.id }),
        ),
    });
    back();
  };

  return (
    <ScrollView className="flex-1 bg-surface" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: routine ? 'Edit routine' : 'New routine' }} />
      <View className="gap-4 p-4">
        {readable ? (
          <RoutineFieldsForm
            initial={routine ? routineFieldsOf(routine) : {}}
            saving={create.isPending || update.isPending}
            onSave={(fields) => {
              if (routine) update.mutate({ id: routine.id, ...fields, today }, { onSuccess: back });
              else create.mutate({ ...fields, today }, { onSuccess: back });
            }}
          />
        ) : (
          <Text className="text-sm text-inkMuted">
            A newer version of Avchetan set how this one repeats. Update Avchetan on this phone to
            edit it; you can still pause or delete it.
          </Text>
        )}
        {routine ? (
          <View className="flex-row gap-2 border-t border-line pt-4">
            {routine.pausedAt ? (
              <Button
                label="Resume"
                onPress={() => resume.mutate({ id: routine.id, today }, { onSuccess: back })}
              />
            ) : (
              <Button label="Pause" onPress={() => pause.mutate(routine.id, { onSuccess: back })} />
            )}
            <Button danger="plain" label="Delete" onPress={remove} />
          </View>
        ) : null}
        <Failure error={create.error ?? update.error ?? pause.error ?? resume.error} />
      </View>
    </ScrollView>
  );
}
