// What every part of the scene is handed each frame, worked out once in
// aero.ts from rox's object, so each part reads the music the same way.

import type * as THREE from "three/webgpu";

import type { Listener } from "./listen.ts";

export type { Three } from "../../vendor/rox-three/src/visual.ts";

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
  /** How far the aurora leans toward the accent: only a cool accent moves it. */
  auroraLean: number;
  /** How much aurora shows, 0 to 1, eased: the Aurora setting, at night or always. */
  aurora: number;
  /** How many bubbles, against the scene's own count: the Bubbles setting, eased. */
  bubbles: number;
  /** How strongly the scene answers the music, 1 as it was made: the Calm to Lively setting, eased. */
  response: number;
  /** The solid colour around the pane, when rox names one. */
  stage: THREE.Color | null;
  /** The pointer, -1 to 1 from the picture's centre, eased: where the camera leans. */
  lean: { x: number; y: number };
  /** The window's colour, its hue and saturation, and how colourful it is, 0 for a grey. */
  groundHue: { h: number; s: number };
  groundWeight: number;
  /** The orbit's turn in radians and its zoom, eased, for the parts drawn flat. */
  view: { yaw: number; pitch: number; zoom: number };
  /**
   * The pointer as the sky reads it: where it is, 0 to 1 on the sky, how
   * much it shows, 0 to 1, eased in and out, and how hard a drag stirs.
   */
  hand: { x: number; y: number; amount: number; stir: number };
  /** 0 is everything, higher draws less. */
  quality: number;
}
