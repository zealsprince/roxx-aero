// What every part of the scene is handed each frame, worked out once in
// aero.ts from rox's object, so each part reads the music the same way.

import type * as THREE from "three/webgpu";

import type { Listener } from "./listen.ts";

export type { Three } from "../vendor/rox-three/src/visual.ts";

export interface Frame {
  dt: number;
  elapsed: number;
  /** The picture's width over its height. */
  aspect: number;
  /** 0 by day, 1 by night, eased between when the theme flips. */
  night: number;
  bass: number;
  mid: number;
  high: number;
  level: number;
  beat: number;
  hit: boolean;
  playing: boolean;
  listener: Listener;
  /** The app's accent, or the cover's colour under song theming, and how far to lean toward it. */
  accent: THREE.Color;
  accentLean: number;
  /** The solid colour around the pane, when rox names one. */
  stage: THREE.Color | null;
  /** The pointer, -1 to 1 from the picture's centre, eased: where the camera leans. */
  lean: { x: number; y: number };
  /** 0 is everything, higher draws less. */
  quality: number;
}
