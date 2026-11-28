// What a visual is, and everything it can read. A visual imports these as
// types only, so it runs unchanged under rox, in the headless preview and in
// the browser page, each of which hands it the three it runs on.

import type * as THREE from "three/webgpu";

import type { Orbit } from "./orbit.ts";
import type { Pointer } from "./pointer.ts";
import type { Preview } from "./previews.ts";
import type { Setting, SettingValue } from "./settings.ts";

export type { Orbit, OrbitOptions } from "./orbit.ts";
export type { Pointer, PointerButton, PointerEvent } from "./pointer.ts";
export type { Preview, Shot } from "./previews.ts";
export type { Setting, SettingsOf, SettingValue } from "./settings.ts";

/** The `three/webgpu` module: every class three has, plus `three.TSL`. */
export type Three = typeof THREE;

/** One signal from the user's pool, as rox sent it. */
export interface RoxSignal {
  /** The user's name for it, or one rox worded, like `band 30-120 Hz`. */
  readonly name: string;
  /** `band`, `level`, `onset`, `beat`, `trigger`, `aggregate`, or a kind this host doesn't know. */
  readonly kind: string;
  /** The band in Hz for a `band`, `onset`, `beat` or `trigger`, else null. */
  readonly low: number | null;
  readonly high: number | null;
  /** The newest value rox sent, 0 to 1, shaped by the signal's own Response and Threshold. */
  readonly value: number;
  /** The highest value since the last frame: what to read for a pulse, which can come and go between two frames. */
  readonly peak: number;
}

/**
 * The theme's colours, in three's working colour space, ready for
 * `material.color.copy()`. rox sends a theme's colours once, as they'll be
 * when its own fade lands, and the host eases every colour here toward them
 * over the third of a second rox's fade takes, so a visual that reads them
 * each frame fades with the app.
 */
export interface Palette {
  readonly background: THREE.Color;
  readonly surface: THREE.Color;
  readonly text: THREE.Color;
  readonly muted: THREE.Color;
  readonly accent: THREE.Color;
  readonly highlight: THREE.Color;
  /**
   * The solid colour around the picture, when rox names one: a Renderer
   * panel's background at full Surface Opacity, a canvas's stage, the
   * window's floor behind a backdrop while song theming is off.
   */
  readonly stage: THREE.Color | null;
  /** What the picture sits on: `stage` when rox names one, else `background`. Never null. */
  readonly ground: THREE.Color;
  /** The cover's two colours, while song theming is on. */
  readonly artPrimary: THREE.Color | null;
  readonly artSecondary: THREE.Color | null;
  /** True when the background wants light text over it, as rox last said. */
  readonly dark: boolean;
  /** 0 for a light theme to 1 for a dark one, eased with the colours, for a scene that turns with the theme. */
  readonly darkness: number;
}

/**
 * The music's spectrum, read from rox once a frame. Every value runs from 0
 * to 1 over rox's -66 to -12 dB window, smoothed on the host's clock the way
 * a pool band is at its default Response, and all zeros with nothing playing.
 */
export interface RoxSpectrum {
  /** 128 bins evenly spaced in pitch from 20 Hz to 20 kHz. Bin `i` starts at `20 * 1000 ** (i / 128)` Hz. */
  readonly log: Float32Array;
  /** 512 bins 21.533 Hz apart from 0 Hz, the layout ShaderToy-style audio shaders read. */
  readonly linear: Float32Array;
  /**
   * Both rows as one 512 by 2 texture of single bytes in the red channel,
   * filtered linearly. Sample `v = 0.25` for the log row, stretched across
   * the width so `u = (bin + 0.5) / 128`, and `v = 0.75` for the linear row,
   * `u = (bin + 0.5) / 512`. Updated in place.
   */
  readonly texture: THREE.DataTexture;
}

/** The values a visual's settings hold when nothing narrower is known. */
export type Settings = Readonly<Record<string, SettingValue>>;

/** The music and its surroundings, updated in place before each frame. */
export interface Rox<S = Settings> {
  /** The lowest band, 0 to 1. Eased so a frame never pops, and spread over its own recent range so a loud master still moves. */
  readonly bass: number;
  /** The middle band, 0 to 1, eased and spread the same way. */
  readonly mid: number;
  /** The highest band, 0 to 1, eased and spread the same way. */
  readonly high: number;
  /** The whole spectrum's loudness, 0 to 1, eased and spread the same way. */
  readonly level: number;
  /** A pulse, 0 to 1: it jumps on a hit and falls back over a few frames. */
  readonly beat: number;
  /** True on the one frame a hit lands, for starting something. */
  readonly hit: boolean;
  /** Every signal in the user's pool, raw, in pool order. */
  readonly signals: readonly RoxSignal[];
  /** A pool signal's newest value by name or index, 0 when there's none. */
  signal(which: string | number): number;
  /** The playing position in seconds, as rox last sent it. */
  readonly time: number;
  /** Whether music is playing now. */
  readonly playing: boolean;
  /** Seconds of music played, or the pool's running total when it has one: a phase that only moves with the music. */
  readonly phase: number;
  readonly palette: Palette;
  /** The playing track's cover, 256 by 256, upright, or null. `cover.version` goes up when it changes. */
  readonly cover: THREE.DataTexture | null;
  /** The music's spectrum, or null when rox lent none: an older rox, or a manifest without `spectrum: true`. */
  readonly spectrum: RoxSpectrum | null;
  /**
   * The pointer: where it is, whether it's over the picture, which buttons
   * are held, and this frame's presses, releases, clicks, drags and scroll.
   * rox never sends it to a backdrop, and then `over` stays false.
   */
  readonly pointer: Pointer;
  /** The picture's size in pixels. It changes when rox resizes the target: read it every frame, or in `resize`. */
  readonly width: number;
  readonly height: number;
  /**
   * Every setting the manifest declares, with the value the user picked on
   * this render target or its default. The same object all along, changed
   * in place when the user moves one.
   */
  readonly settings: S;
  /** Seconds since the last frame. */
  readonly dt: number;
  /** Frames drawn so far. */
  readonly frame: number;
  /** Seconds since the visual started, on the host's own clock. It keeps going with nothing playing. */
  readonly elapsed: number;
}

/** Bloom, the glow around bright pixels. Change it from `update` and the next frame uses it. */
export interface Bloom {
  /** How strong the glow is. 0 turns it off. */
  strength: number;
  /** How far it spreads, 0 to 1. */
  radius: number;
  /** The brightness, in linear light, a pixel needs before it glows. */
  threshold: number;
}

/** What a visual hands back: the host draws `scene` through `camera` every frame. */
export interface VisualScene<S = Settings> {
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Called before each frame with the seconds since the last. */
  update?(dt: number): void;
  /** Read every frame. Leave it out for no bloom. */
  bloom?: Bloom;
  /** three's tone mapping, `three.ACESFilmicToneMapping` and the like. Leave it out for none. */
  toneMapping?: THREE.ToneMapping;
  /** The exposure the tone mapping uses, 1 when left out. */
  exposure?: number;
  /**
   * Middle or right drag turns `camera` round a target and scroll moves it
   * in and out, within the limits it was made with. Leave it out and the
   * pointer only does what `update` makes of it.
   */
  orbit?: Orbit;
  /**
   * Called after the picture changes size, before the next `update`, with
   * `rox.width` and `rox.height` already the new size. The host has resized
   * the renderer and set the camera's aspect: this is for anything the
   * visual sized itself, like a render target of its own.
   */
  resize?(rox: Rox<S>): void;
  /**
   * Called before the next `update` when the user changed settings, with the
   * keys that changed. `rox.settings` holds the new values already, so a
   * visual that reads them every frame needs no hook.
   */
  settings?(rox: Rox<S>, changed: readonly (keyof S & string)[]): void;
}

/** A visual: build the scene once from `three` and `rox`, then animate it in `update`. */
export type Visual<S = Settings> = (three: Three, rox: Rox<S>) => VisualScene<S> | Promise<VisualScene<S>>;

/** What a visual's package asks rox for, read by `deno task package`. */
export interface Manifest {
  /** What the Add Render Target menu lists. */
  readonly label: string;
  readonly description: string;
  /** Whether the visual reads `rox.cover`. Without it `rox.cover` stays null under rox. */
  cover?: boolean;
  /** Whether the visual reads `rox.spectrum`. Without it `rox.spectrum` stays null under rox. */
  spectrum?: boolean;
  /**
   * Whether a new render target should pause the visual while the music is
   * paused or stopped. Only the starting value of the target's Pause With
   * the Music setting, which the user owns from then on. Off when left out.
   */
  rests?: boolean;
  /**
   * Whether the visual follows its render target's size without a restart.
   * On when left out: the host resizes the renderer and the camera's aspect
   * for it. Set it to false only for a visual that can't draw at a new size.
   */
  resizes?: boolean;
  /** What a render target lets the user set for this visual, read in `rox.settings`. */
  settings?: readonly Setting[];
  /**
   * Up to six pictures of the visual for its Renderers row, its enable card
   * and rox's viewer. Each `file` is a path from the visual's own file; the
   * package carries it as `previews/<its name>`. `deno task shoot` makes the
   * ones with a `shot`.
   */
  previews?: readonly Preview[];
}
