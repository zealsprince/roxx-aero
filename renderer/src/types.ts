import type * as THREE from "three/webgpu";

import type { Listener } from "./listen.ts";

export type { Three } from "../../vendor/rox-three/src/visual.ts";

export interface Frame {
  dt: number;
  elapsed: number;
  aspect: number;
  night: number;
  bass: number;
  mid: number;
  high: number;
  level: number;
  beat: number;
  hit: boolean;
  playing: boolean;
  listener: Listener;
  accent: THREE.Color;
  accentLean: number;
  auroraLean: number;
  aurora: number;
  bubbles: number;
  response: number;
  stage: THREE.Color | null;
  lean: { x: number; y: number };

  groundHue: { h: number; s: number };
  groundWeight: number;
  view: { yaw: number; pitch: number; zoom: number };

  hand: { x: number; y: number; amount: number; stir: number };

  quality: number;
}
