// The Aero look's own colours, day and night, taken from the generator that
// draws its pictures (scripts/workspaces/aero_assets.py in rox): the sky's
// ramp and horizon glow, the clouds, the two hills, the aurora's two ribbons,
// and the glass. Hex strings in sRGB, as the look writes them.

export interface Scheme {
  /** The sky from the zenith down to the horizon, at 0, 0.38, 0.68, 0.84 and 1 of the way. */
  sky: readonly [string, string, string, string, string];
  /** The band of light along the horizon, and the sun's or the moon's halo. */
  glow: string;
  cloudLit: string;
  cloudShade: string;
  /** The far hills and the near ones, each from its crest down. */
  farTop: string;
  farBottom: string;
  nearTop: string;
  nearBottom: string;
  /** What the hills' glossy rim shines with. */
  rim: string;
  /** The water, near the horizon and at the bottom of the picture. */
  waterFar: string;
  waterNear: string;
}

export const DAY: Scheme = {
  sky: ["#0f6fd6", "#3aa2ee", "#8fd4fa", "#d6f4ff", "#b5e8fb"],
  glow: "#fffbea",
  cloudLit: "#ffffff",
  cloudShade: "#b4d3ec",
  farTop: "#b8f0b0",
  farBottom: "#55c2a0",
  nearTop: "#7ee04a",
  nearBottom: "#1f9a3a",
  rim: "#ffffff",
  waterFar: "#4fb8e8",
  waterNear: "#0b5fa8",
};

export const NIGHT: Scheme = {
  sky: ["#060d2e", "#13306b", "#1d6a96", "#3fa7b8", "#1c5a74"],
  glow: "#8be9ff",
  cloudLit: "#3c5f99",
  cloudShade: "#14284f",
  farTop: "#2a5f7a",
  farBottom: "#123552",
  nearTop: "#1f6f5c",
  nearBottom: "#07263a",
  rim: "#8fe8ff",
  waterFar: "#123d66",
  waterNear: "#040f24",
};

/** The aurora's ribbons, from their lower edge up into the air. */
export const AURORA = {
  green: ["#9dffb4", "#38f2c4", "#8a7dff"],
  cyan: ["#7cf7ff", "#45c8ff", "#c58bff"],
} as const;

/** How far the app's colours lean the aurora and the soap film: lightly, so the scene keeps its own. */
export const ACCENT_LEAN = 0.25;

/** Seconds for the scene to turn from day to night or back when the theme flips. */
export const THEME_EASE = 1.6;

/** Moves `now` toward `target` (0 day, 1 night) at the theme's pace, smoothly at both ends. */
export function easeTheme(now: number, target: number, dt: number): number {
  const step = dt / THEME_EASE;
  return target > now ? Math.min(now + step, target) : Math.max(now - step, target);
}

/** A 0 to 1 ramp with soft ends, for whatever `easeTheme` moves along. */
export function smooth(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}
