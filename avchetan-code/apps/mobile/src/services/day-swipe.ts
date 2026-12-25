/** How far a sideways move goes before it is a swipe; a task row's Swipeable starts at 10. */
export const START_PX = 30;
/** How far, or how fast, a finished swipe has to be to change the day. */
export const CHANGE_PX = 80;
const CHANGE_SPEED = 600;

/**
 * Which way a finished sideways swipe moves the day: left is the next day, right the day before
 * (R43, docs/product/new-look.md#6-v091-your-own-colours-and-the-extras). 0 for too short.
 */
export function swipeStep(dx: number, vx: number): -1 | 0 | 1 {
  if (Math.abs(dx) < CHANGE_PX && Math.abs(vx) < CHANGE_SPEED) return 0;
  return dx < 0 ? 1 : -1;
}

/** How long the day takes to slide away, and the next one to slide in. */
export const SLIDE_MS = 180;

/**
 * Where a changing day slides: the old one leaves the way the finger went, the new one comes in
 * from the other side (the next day from the right, as on a page you turn).
 */
export function slideTargets(step: -1 | 1, width: number): { out: number; from: number } {
  return { out: -step * width, from: step * width };
}
