// The look's own colours, as look/aero_assets.py draws them: change both together.

import type * as THREE from "three/webgpu";

export interface Scheme {
  sky: readonly [string, string, string, string, string];
  glow: string;
  cloudLit: string;
  cloudShade: string;
  farTop: string;
  farBottom: string;
  nearTop: string;
  nearBottom: string;
  rim: string;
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

export const AURORA = {
  green: ["#9dffb4", "#38f2c4", "#8a7dff"],
  cyan: ["#7cf7ff", "#45c8ff", "#c58bff"],
} as const;

export const ACCENT_LEAN = 0.25;

export const COOL_FROM = 120;
export const COOL_TO = 300;
const COOL_FADE = 30;

export function auroraLean(degrees: number, saturation: number): number {
  const hue = ((degrees % 360) + 360) % 360;

  const around = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const outside = hue >= COOL_FROM && hue <= COOL_TO
    ? 0
    : Math.min(around(hue, COOL_FROM), around(hue, COOL_TO));

  const pull = Math.max(1 - outside / COOL_FADE, 0);
  return ACCENT_LEAN * pull * Math.min(saturation * 2, 1);
}

export const THEME_EASE = 1.6;

export function easeTheme(now: number, target: number, dt: number): number {
  const step = dt / THEME_EASE;
  return target > now ? Math.min(now + step, target) : Math.max(now - step, target);
}

export function smooth(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

export const GROUND_LEAN = {
  night: { upper: 0.4, lower: 0.3, water: 0.32 },
  day: { upper: 0.06, lower: 0.28, water: 0.1 },
} as const;

const FULL_CHROMA = 0.08;

export interface Lean {
  upper: number;
  lower: number;
  water: number;
}

export function groundWeight(ground: THREE.Color, scratch: { r: number; g: number; b: number }): number {
  ground.getRGB(scratch, "srgb");
  const chroma = Math.max(scratch.r, scratch.g, scratch.b) - Math.min(scratch.r, scratch.g, scratch.b);
  return Math.min(chroma / FULL_CHROMA, 1);
}

export function groundLean(weight: number, night: number): Lean {
  const { day, night: dark } = GROUND_LEAN;
  const at = (a: number, b: number) => (a + (b - a) * night) * weight;
  return {
    upper: at(day.upper, dark.upper),
    lower: at(day.lower, dark.lower),
    water: at(day.water, dark.water),
  };
}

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
