import type * as THREE from "three/webgpu";

import type { Orbit } from "./orbit.ts";
import type { Pointer } from "./pointer.ts";
import type { Preview } from "./previews.ts";
import type { Setting, SettingValue } from "./settings.ts";

export type { Orbit, OrbitOptions } from "./orbit.ts";
export type { Pointer, PointerButton, PointerEvent } from "./pointer.ts";
export type { Preview, Shot } from "./previews.ts";
export type { Setting, SettingsOf, SettingValue } from "./settings.ts";

export type Three = typeof THREE;

export interface RoxSignal {
  readonly name: string;
  readonly kind: string;
  readonly low: number | null;
  readonly high: number | null;
  readonly value: number;
  readonly peak: number;
}

export interface Palette {
  readonly background: THREE.Color;
  readonly surface: THREE.Color;
  readonly text: THREE.Color;
  readonly muted: THREE.Color;
  readonly accent: THREE.Color;
  readonly highlight: THREE.Color;
  readonly stage: THREE.Color | null;
  readonly ground: THREE.Color;
  readonly artPrimary: THREE.Color | null;
  readonly artSecondary: THREE.Color | null;
  readonly dark: boolean;
  readonly darkness: number;
}

export interface RoxSpectrum {
  readonly log: Float32Array;
  readonly linear: Float32Array;
  /** Both rows as a 512 by 2 red-channel byte texture: log at `v = 0.25`, linear at `v = 0.75`. */
  readonly texture: THREE.DataTexture;
}

export type Settings = Readonly<Record<string, SettingValue>>;

/** The music and its surroundings, updated in place before each frame. */
export interface Rox<S = Settings> {
  readonly bass: number;
  readonly mid: number;
  readonly high: number;
  readonly level: number;
  readonly beat: number;
  readonly hit: boolean;
  readonly signals: readonly RoxSignal[];
  signal(which: string | number): number;
  readonly time: number;
  readonly playing: boolean;
  readonly phase: number;
  readonly palette: Palette;
  readonly cover: THREE.DataTexture | null;
  readonly spectrum: RoxSpectrum | null;
  readonly pointer: Pointer;
  readonly width: number;
  readonly height: number;
  readonly settings: S;
  readonly dt: number;
  readonly frame: number;
  readonly elapsed: number;
}

export interface Bloom {
  strength: number;
  radius: number;
  /** The brightness, in linear light, a pixel needs before it glows. */
  threshold: number;
}

export interface VisualScene<S = Settings> {
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Called before each frame with the seconds since the last. */
  update?(dt: number): void;
  bloom?: Bloom;
  toneMapping?: THREE.ToneMapping;
  exposure?: number;
  orbit?: Orbit;
  resize?(rox: Rox<S>): void;
  settings?(rox: Rox<S>, changed: readonly (keyof S & string)[]): void;
}

export type Visual<S = Settings> = (three: Three, rox: Rox<S>) => VisualScene<S> | Promise<VisualScene<S>>;

export interface Manifest {
  readonly label: string;
  readonly description: string;
  cover?: boolean;
  spectrum?: boolean;
  rests?: boolean;
  resizes?: boolean;
  settings?: readonly Setting[];
  previews?: readonly Preview[];
}
