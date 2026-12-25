import type { ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { START_PX, swipeStep } from '../services/day-swipe';
import { useReduceMotion } from '../theme/motion';

/** The day follows the finger only a little: it hints, it doesn't slide away. */
const FOLLOW = 0.25;
const FOLLOW_MAX = 48;

/**
 * Swipe sideways anywhere on the day to go to the day before or after. A swipe that starts on a
 * task row stays the row's Done or Tomorrow: the row's Swipeable starts sooner and wins. Moving
 * up or down first is a scroll, never a swipe. With Android's animations off the day stays put
 * while the finger moves, and changes when it lifts.
 */
export function DaySwipe(props: { onStep: (step: -1 | 1) => void; children: ReactNode }) {
  const shift = useSharedValue(0);
  const still = useReduceMotion();
  const step = (dx: number, vx: number) => {
    const s = swipeStep(dx, vx);
    if (s !== 0) props.onStep(s);
  };
  // On the JS thread: the callbacks call props, and the follow is only a hint.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-START_PX, START_PX])
    .failOffsetY([-15, 15])
    .onUpdate((e) => {
      if (still) return;
      const follow = e.translationX * FOLLOW;
      shift.value = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, follow));
    })
    .onEnd((e) => {
      step(e.translationX, e.velocityX);
    })
    .onFinalize(() => {
      shift.value = withTiming(0, { duration: 150 });
    });
  const style = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ translateX: shift.value }],
  }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style}>{props.children}</Animated.View>
    </GestureDetector>
  );
}
