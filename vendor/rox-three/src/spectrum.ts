// The music's spectrum as a visual reads it: rox's two rows taken in once a
// frame, smoothed on the host's clock, and copied into a texture a shader can
// sample. Also the rows a fake rox works out from its own FFT, so the
// previews hand a visual the same shapes rox does.

import type * as THREE from "three/webgpu";

import { LINEAR_BIN_HZ, LINEAR_BINS, LOG_BINS, LOG_HIGH_HZ, LOG_LOW_HZ } from "./layout.ts";
import type { RoxSpectrum, Three } from "./visual.ts";

/**
 * The guide's suggestion for smoothing the rows: toward the new value at a
 * pool band's own rates at its default Response, about 21 a second rising
 * and 6 falling. Both rows are each FFT as it is, and a bar that falls as
 * fast as the music flickers.
 */
export const RISE = 21.5;
export const FALL = 5.7;

/** The texture is the linear row's width, and the log row is stretched to fill it. */
export const TEXTURE_WIDTH = LINEAR_BINS;

const FLOOR_DB = -66;
const SPAN_DB = 54;

/** A magnitude in dB against a full-scale sine, as a value in rox's window. */
export function normalise(db: number): number {
  const v = (db - FLOOR_DB) / SPAN_DB;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** The mean of `row` from bin `from` up to but not including `to`. */
export function mean(row: ArrayLike<number>, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += row[i];
  return to > from ? sum / (to - from) : 0;
}

/** The highest value in `row` from bin `from` up to but not including `to`. */
export function peak(row: ArrayLike<number>, from: number, to: number): number {
  let top = 0;
  for (let i = from; i < to; i++) top = Math.max(top, row[i]);
  return top;
}

export class SpectrumState {
  readonly out: RoxSpectrum;

  /** The newest rows as rox wrote them, before smoothing. */
  readonly rawLog = new Float32Array(LOG_BINS);
  readonly rawLinear = new Float32Array(LINEAR_BINS);
  /** Whether the newest rows came while music played. */
  playing = false;

  #log: Float32Array;
  #linear: Float32Array;
  #texture: THREE.DataTexture;
  #bytes: Uint8Array;

  constructor(three: Three) {
    this.#log = new Float32Array(LOG_BINS);
    this.#linear = new Float32Array(LINEAR_BINS);
    this.#bytes = new Uint8Array(TEXTURE_WIDTH * 2);

    // One byte a texel in the red channel, the format every WebGPU and WebGL 2
    // device can filter. A float format can't be filtered everywhere, and a
    // byte is 0.2 dB of rox's window, finer than a picture shows.
    const texture = new three.DataTexture(
      this.#bytes,
      TEXTURE_WIDTH,
      2,
      three.RedFormat,
      three.UnsignedByteType,
    );
    texture.magFilter = three.LinearFilter;
    texture.minFilter = three.LinearFilter;
    texture.wrapS = three.ClampToEdgeWrapping;
    texture.wrapT = three.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    this.#texture = texture;

    this.out = { log: this.#log, linear: this.#linear, texture };
  }

  /** The newest rows. Values outside 0 to 1, or not numbers, are held to it. */
  take(log: ArrayLike<number>, linear: ArrayLike<number>, playing: boolean): void {
    for (let i = 0; i < LOG_BINS; i++) this.rawLog[i] = clamp01(log[i]);
    for (let i = 0; i < LINEAR_BINS; i++) this.rawLinear[i] = clamp01(linear[i]);
    this.playing = playing;
  }

  /** Moves the smoothed rows on by `dt` seconds and refreshes the texture. */
  step(dt: number): void {
    const rise = Math.min(RISE * dt, 1);
    const fall = Math.min(FALL * dt, 1);
    const ease = (row: Float32Array, raw: Float32Array) => {
      for (let i = 0; i < row.length; i++) {
        const to = raw[i];
        row[i] += (to - row[i]) * (to > row[i] ? rise : fall);
      }
    };
    ease(this.#log, this.rawLog);
    ease(this.#linear, this.rawLinear);

    // The log row's 128 bins stretched over the texture's 512 texels, each
    // texel the value a 128-wide row would give under linear filtering, so
    // u = (bin + 0.5) / 128 lands on a bin's centre either way.
    const bytes = this.#bytes;
    for (let j = 0; j < TEXTURE_WIDTH; j++) {
      const at = ((j + 0.5) / TEXTURE_WIDTH) * LOG_BINS - 0.5;
      const lo = Math.max(Math.floor(at), 0);
      const hi = Math.min(lo + 1, LOG_BINS - 1);
      const t = Math.min(Math.max(at - lo, 0), 1);
      bytes[j] = Math.round((this.#log[lo] + (this.#log[hi] - this.#log[lo]) * t) * 255);
      bytes[TEXTURE_WIDTH + j] = Math.round(this.#linear[j] * 255);
    }
    this.#texture.needsUpdate = true;
  }
}

function clamp01(x: number): number {
  return x > 0 ? (x < 1 ? x : 1) : 0;
}

/** Bin `i`'s lower edge in the log row, in Hz. */
export function logEdge(i: number): number {
  return LOG_LOW_HZ * (LOG_HIGH_HZ / LOG_LOW_HZ) ** (i / LOG_BINS);
}

/**
 * The rows rox writes, worked out from one FFT the way the guide's "The
 * rows" describes them: `db` holds bins 0 to N/2 in dB against a full-scale
 * sine, `binHz` apart. A log bin at least an FFT bin wide reads the loudest
 * FFT bin whose centre falls inside it; a narrower one reads a parabola
 * fitted in dB through the three FFT bins nearest its centre. The linear row
 * reads the magnitude at each 21.533 Hz step, interpolated between the two
 * FFT bins either side.
 */
export function rowsFromDb(
  db: ArrayLike<number>,
  binHz: number,
  log: Float32Array,
  linear: Float32Array,
): void {
  const last = db.length - 1;

  for (let i = 0; i < LOG_BINS; i++) {
    const low = logEdge(i);
    const high = logEdge(i + 1);

    let loudest = -Infinity;
    if (high - low >= binHz) {
      for (let k = Math.ceil(low / binHz); k * binHz < high && k <= last; k++) {
        loudest = Math.max(loudest, db[k]);
      }
    }

    if (loudest === -Infinity) {
      const centre = Math.sqrt(low * high) / binHz;
      const k = Math.min(Math.max(Math.round(centre), 1), last - 1);
      const x = centre - k;
      const [a, b, c] = [db[k - 1], db[k], db[k + 1]];
      loudest = b + 0.5 * x * (c - a) + 0.5 * x * x * (c - 2 * b + a);
    }
    log[i] = normalise(loudest);
  }

  for (let j = 0; j < LINEAR_BINS; j++) {
    const at = (j * LINEAR_BIN_HZ) / binHz;
    const k = Math.min(Math.floor(at), last - 1);
    const t = at - k;
    const magnitude = 10 ** (db[k] / 20) * (1 - t) + 10 ** (db[k + 1] / 20) * t;
    linear[j] = magnitude > 0 ? normalise(20 * Math.log10(magnitude)) : 0;
  }
}
