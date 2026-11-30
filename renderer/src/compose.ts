export const TALL = 0.75;
export const WIDE = 16 / 9;

export function wideness(aspect: number, from = TALL, to = WIDE): number {
  const t = (Math.log(aspect) - Math.log(from)) / (Math.log(to) - Math.log(from));
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function horizonAt(aspect: number): number {
  return lerp(0.72, 0.66, wideness(aspect));
}

export function orbReachAt(aspect: number): number {
  return lerp(0.7, 1, wideness(aspect, TALL, 1.2));
}

export function orbScaleAt(aspect: number): number {
  return lerp(0.8, 1, wideness(aspect, TALL, 1.2));
}

export function fovAt(aspect: number): number {
  if (aspect >= 1) return 40;
  const half = Math.tan((20 * Math.PI) / 180) / Math.sqrt(aspect);
  return (2 * Math.atan(half) * 180) / Math.PI;
}
