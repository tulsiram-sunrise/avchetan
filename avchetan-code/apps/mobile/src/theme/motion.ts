import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Android's *Remove animations* (docs/product/new-look.md §6): with it on, nothing slides or
 * fades. There's no switch in Avchetan. Reanimated's own animations (a task row snapping back,
 * the day springing back) already follow it by themselves; this is for the rest.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        if (current) setReduce(on);
      },
      () => undefined,
    );
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      current = false;
      listener.remove();
    };
  }, []);
  return reduce;
}
