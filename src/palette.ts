// The Aero look's own colours, day and night, taken from the generator that
// draws its pictures (scripts/workspaces/aero_assets.py in rox): the sky's
// ramp and horizon glow, the clouds, the two hills, the aurora's two ribbons,
// and the glass. Hex strings in sRGB, as the look writes them. And how far
// the scene leans toward the colour of the window it sits in.

import type * as THREE from "three/webgpu";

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

/**
 * The hues, in degrees, an aurora can take from the accent: green through
 * cyan and blue to violet. rox's default accent is amber, and a quarter of
 * amber turned the ribbons a yellow green no aurora has.
 */
export const COOL_FROM = 120;
export const COOL_TO = 300;
/** Degrees past either end over which a hue's pull fades to nothing. */
const COOL_FADE = 30;

/**
 * How far the aurora leans toward an accent of hue `degrees`: all of
 * `ACCENT_LEAN` inside the cool range, nothing for a warm hue, and a fade
 * between. A grey accent, with no hue to speak of, leans it as little.
 */
export function auroraLean(degrees: number, saturation: number): number {
  const hue = ((degrees % 360) + 360) % 360;

  // How far outside the range, around the circle either way.
  const around = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const outside = hue >= COOL_FROM && hue <= COOL_TO
    ? 0
    : Math.min(around(hue, COOL_FROM), around(hue, COOL_TO));

  const pull = Math.max(1 - outside / COOL_FADE, 0);
  return ACCENT_LEAN * pull * Math.min(saturation * 2, 1);
}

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

/**
 * How far each part of the scene leans toward the hue of the window's
 * ground, at its fullest: the ground is a strongly coloured one, a deep
 * navy or a wine a cover turned the theme to. By night most of the sky takes
 * the window's hue, since a dark panel that fights the window round it reads
 * as a hole; by day only the haze low over the horizon does, so a pale pink
 * or cream window warms the light without turning the blue sky pink. The
 * hills keep their own greens either way: they're what makes it Aero.
 */
export const GROUND_LEAN = {
  night: { upper: 0.4, lower: 0.3, water: 0.32 },
  day: { upper: 0.06, lower: 0.28, water: 0.1 },
} as const;

/** A ground this colourful leans the scene fully: about a navy like #0c1424. A grey leans it not at all. */
const FULL_CHROMA = 0.08;

export interface Lean {
  upper: number;
  lower: number;
  water: number;
}

/**
 * How colourful `ground` is, 0 to 1, by its sRGB chroma: the span between
 * its strongest and weakest channel. rox's stock dark and light themes are
 * grey and lean nothing; a cover-tinted window leans by how much colour it
 * carries.
 */
export function groundWeight(ground: THREE.Color, scratch: { r: number; g: number; b: number }): number {
  ground.getRGB(scratch, "srgb");
  const chroma = Math.max(scratch.r, scratch.g, scratch.b) - Math.min(scratch.r, scratch.g, scratch.b);
  return Math.min(chroma / FULL_CHROMA, 1);
}

/** Each part's lean, between day and night, for a ground of `weight`. */
export function groundLean(weight: number, night: number): Lean {
  const { day, night: dark } = GROUND_LEAN;
  const at = (a: number, b: number) => (a + (b - a) * night) * weight;
  return {
    upper: at(day.upper, dark.upper),
    lower: at(day.lower, dark.lower),
    water: at(day.water, dark.water),
  };
}

/**
 * Moves `colour` toward the ground's hue by `amount`, keeping its own
 * lightness and most of its saturation, so the sky takes the window's hue
 * without taking its darkness or its greyness.
 */
export function leanHue(
  colour: THREE.Color,
  ground: { h: number; s: number },
  amount: number,
  scratch: { colour: THREE.Color; hsl: { h: number; s: number; l: number } },
): void {
  if (amount <= 0) return;

  colour.getHSL(scratch.hsl, "srgb");
  const saturation = Math.max(scratch.hsl.s * 0.85, Math.min(ground.s, 0.6));
  scratch.colour.setHSL(ground.h, saturation, scratch.hsl.l, "srgb");
  colour.lerp(scratch.colour, amount);
}
