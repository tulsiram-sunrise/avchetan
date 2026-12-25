import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';
import { usePalette } from '../theme/theme';
import { Text } from './text';

/** What shows under a task row as it is swiped: Done to the right, Tomorrow to the left. */
export function SwipeAction(props: {
  icon: 'checkmark' | 'calendar-outline';
  label: string;
  right?: boolean;
}) {
  // Theme colours tested to read well together: the accent for Done, ink for later.
  const palette = usePalette();
  const color = props.right ? palette.surface : palette.onAccent;
  const background = props.right ? 'justify-end bg-ink' : 'bg-accent';
  return (
    <View className={`flex-1 flex-row items-center gap-2 px-5 ${background}`}>
      <Ionicons name={props.icon} size={20} color={color} />
      <Text className="text-sm font-semibold" style={{ color }}>
        {props.label}
      </Text>
    </View>
  );
}
