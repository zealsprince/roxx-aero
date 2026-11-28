// How the scene lays itself out for the picture's shape. rox's render
// target follows its pane, so the shape changes smoothly as the window is
// dragged: every rule here is a continuous function of the aspect, with no
// step where a threshold used to be, so nothing jumps while the pane moves.
//
// Each rule eases between a tall panel's layout and a wide one's over a
// band of aspects, read on a log scale so 1:2 is as far from square as 2:1.

/** At or under this aspect the scene takes its tall layout. */
export const TALL = 0.75;
/** At or over this aspect it takes its wide one, 16:9. */
export const WIDE = 16 / 9;

/** 0 for a tall panel, 1 for a wide picture, eased between on a log scale. */
export function wideness(aspect: number, from = TALL, to = WIDE): number {
  const t = (Math.log(aspect) - Math.log(from)) / (Math.log(to) - Math.log(from));
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Where the horizon sits, as a fraction of the picture down from its top.
 * A tall panel lowers it so the sky has room; a wide one keeps the lake.
 */
export function horizonAt(aspect: number): number {
  return lerp(0.72, 0.66, wideness(aspect));
}

/** How far out the orbs sit, as a fraction of their place: a tall panel draws them in toward the middle. */
export function orbReachAt(aspect: number): number {
  return lerp(0.7, 1, wideness(aspect, TALL, 1.2));
}

/** How big the orbs are drawn, so a narrow picture isn't filled by one. */
export function orbScaleAt(aspect: number): number {
  return lerp(0.8, 1, wideness(aspect, TALL, 1.2));
}

/** The camera's vertical field of view in degrees for the picture's shape. */
export function fovAt(aspect: number): number {
  // Wide or square, 40 degrees up and down. Narrower than square, the view
  // opens upward and downward by half of what the width lost, so a tall
  // panel's bubbles aren't drawn as wide as the panel.
  if (aspect >= 1) return 40;
  const half = Math.tan((20 * Math.PI) / 180) / Math.sqrt(aspect);
  return (2 * Math.atan(half) * 180) / Math.PI;
}
