// What the scene hears: rox's log spectrum turned into one soft row across
// the picture, the bass on the left and the treble on the right. The aurora
// takes its ribbons' heights from it and each bubble reads the place it
// floats over, so the two always agree on where a note is.
//
// The row is lifted 3 dB an octave so the treble isn't drowned, held to a
// ceiling that follows the music's loudness so a quiet track and a loud one
// both fill it, and blurred a little across, since the scene is soft. At rest
// it eases to a slow wave of its own, so nothing goes flat.

/** The row's span: below 40 Hz a 2048-point FFT can't tell notes apart, and over 8 kHz is mostly air. */
export const LOW_HZ = 40;
export const HIGH_HZ = 8000;
/** Points across the row. The aurora samples it as a texture, so between them it's filtered. */
export const WIDTH = 96;

/** The quietest a ceiling gets, so silence between notes doesn't swell to the top. */
const CEILING_MIN = 0.35;
/** How fast the ceiling falls after a loud passage, per second. It rises at once. */
const CEILING_FALL = 0.12;
/** Below this a bin counts as nothing, rox's window starting under most music's floor. */
const FLOOR = 0.1;
/** Seconds to ease between the music's row and the resting wave. */
const REST_EASE = 1.5;
/** How fast each point's slow average follows it, per second, for what's new against what's held. */
const SLOW = 0.8;

/** Where `x` across the row reads the log row, as a fractional bin. */
export function binAt(x: number): number {
  const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** x;
  return (128 * Math.log(hz / 20)) / Math.log(1000) - 0.5;
}

/** The lift that makes pink noise flat, at `x` across the row. */
export function liftAt(x: number): number {
  const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** x;
  return 0.056 * Math.log2(hz / 1000);
}

/** The resting wave: two slow swells crossing, enough to keep the ribbons moving. */
export function restingAt(x: number, t: number): number {
  return 0.32 + 0.16 * Math.sin(x * 9.4 + t * 0.35) + 0.1 * Math.sin(x * 23 - t * 0.6 + 1.3);
}

export class Listener {
  /** The row, 0 to 1, read from `WIDTH` points across the picture. */
  readonly row = new Float32Array(WIDTH);
  /**
   * What's new at each point: how far it stands over its own slow average,
   * with a little of the row under it. A held pad fades from it and a fresh
   * note stands out, which is what the bubbles listen to.
   */
  readonly fresh = new Float32Array(WIDTH);
  /** How much of the row is the resting wave, 0 while music plays. */
  rest = 1;

  #slow = new Float32Array(WIDTH);

  #ceiling = CEILING_MIN;
  #heard = new Float32Array(WIDTH);
  #bins = Float32Array.from({ length: WIDTH }, (_, i) => binAt(i / (WIDTH - 1)));
  #lifts = Float32Array.from({ length: WIDTH }, (_, i) => liftAt(i / (WIDTH - 1)));

  /**
   * Takes in the newest log row, or null with no spectrum, and moves the
   * rest on by `dt`. `response` scales what the music does to the row, 1 as
   * the scene was made: under it the ribbons and bubbles answer less.
   */
  update(log: ArrayLike<number> | null, playing: boolean, dt: number, elapsed: number, response = 1): void {
    const listening = log !== null && playing;
    this.rest += ((listening ? 0 : 1) - this.rest) * Math.min(dt / REST_EASE * 3, 1);

    // The music's row, lifted, then the loudest of it sets the ceiling.
    let loudest = 0;
    for (let i = 0; i < WIDTH; i++) {
      let v = 0;
      if (log !== null) {
        const at = this.#bins[i];
        const lo = Math.max(Math.floor(at), 0);
        const t = at - lo;
        v = log[lo] + (log[Math.min(lo + 1, 127)] - log[lo]) * t + this.#lifts[i];
      }
      this.#heard[i] = v;
      loudest = Math.max(loudest, v);
    }
    this.#ceiling = Math.max(loudest, this.#ceiling - CEILING_FALL * dt, CEILING_MIN);

    // Spread over the floor and ceiling, blurred three points wide, and
    // mixed with the resting wave by however much the music has stopped.
    const span = this.#ceiling - FLOOR;
    for (let i = 0; i < WIDTH; i++) {
      const left = this.#heard[Math.max(i - 1, 0)];
      const right = this.#heard[Math.min(i + 1, WIDTH - 1)];
      const soft = (left + 2 * this.#heard[i] + right) / 4;
      const music = Math.min(Math.max(((soft - FLOOR) / span) * response, 0), 1);
      this.row[i] = music + (restingAt(i / (WIDTH - 1), elapsed) - music) * this.rest;

      this.#slow[i] += (music - this.#slow[i]) * Math.min(dt * SLOW, 1);
      const news = Math.min(music * 0.3 + Math.max(music - this.#slow[i], 0) * 2.2, 1);
      this.fresh[i] = news * (1 - this.rest);
    }
  }

  /** The row at `x` across the picture, 0 to 1, between points read straight across. */
  at(x: number): number {
    return sample(this.row, x);
  }

  /** What's new at `x` across the picture, 0 to 1. */
  freshAt(x: number): number {
    return sample(this.fresh, x);
  }
}

function sample(row: Float32Array, x: number): number {
  const at = Math.min(Math.max(x, 0), 1) * (WIDTH - 1);
  const lo = Math.floor(at);
  const hi = Math.min(lo + 1, WIDTH - 1);
  return row[lo] + (row[hi] - row[lo]) * (at - lo);
}
