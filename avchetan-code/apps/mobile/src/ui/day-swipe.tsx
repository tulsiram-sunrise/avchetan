import type { ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SLIDE_MS, START_PX, slideTargets, swipeStep } from '../services/day-swipe';
import { useReduceMotion } from '../theme/motion';

/**
 * Swipe sideways anywhere on the day to go to the day before or after. The day follows the
 * finger; let go far or fast enough and it slides away while the next day slides in, otherwise
 * it slides back. A swipe that starts on a task row stays the row's Done or Tomorrow: the row's
 * Swipeable starts sooner and wins. Moving up or down first is a scroll, never a swipe. With
 * Android's animations off the day stays put while the finger moves, and changes when it lifts.
 */
export function DaySwipe(props: { onStep: (step: -1 | 1) => void; children: ReactNode }) {
  const shift = useSharedValue(0);
  const still = useReduceMotion();
  const { width } = useWindowDimensions();

  // Called once the old day is out of sight: show the next one beyond the edge, then bring it in.
  const arrive = (step: -1 | 1) => {
    props.onStep(step);
    shift.value = slideTargets(step, width).from;
    requestAnimationFrame(() => {
      shift.value = withTiming(0, { duration: SLIDE_MS });
    });
  };

  const finish = (dx: number, vx: number) => {
    const step = swipeStep(dx, vx);
    if (step === 0) {
      shift.value = withTiming(0, { duration: SLIDE_MS });
      return;
    }
    if (still) {
      props.onStep(step);
      return;
    }
    shift.value = withTiming(slideTargets(step, width).out, { duration: SLIDE_MS }, (done) => {
      if (done) runOnJS(arrive)(step);
    });
  };

  // On the JS thread: the callbacks call props.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-START_PX, START_PX])
    .failOffsetY([-15, 15])
    .onUpdate((e) => {
      if (!still) shift.value = e.translationX;
    })
    .onEnd((e) => finish(e.translationX, e.velocityX))
    .onFinalize((_e, success) => {
      // A cancelled pan (a scroll took over) puts the day back.
      if (!success) shift.value = withTiming(0, { duration: SLIDE_MS });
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
