// A 2048-point FFT of mono audio, read the way rox's hub reads one: each
// bin's magnitude in decibels against a full-scale sine.

export const FFT_SIZE = 2048;

/** Below this a bin counts as silence, far under the -66 dB the bands start at. */
const FLOOR_DB = -160;

export class Spectrum {
  readonly size: number;
  /** Each bin's level in dB, bins 0 to size / 2, refreshed by `analyse`. */
  readonly db: Float32Array;

  #window: Float32Array;
  #re: Float32Array;
  #im: Float32Array;
  #reverse: Uint32Array;
  #cos: Float32Array;
  #sin: Float32Array;
  #scale: number;

  constructor(size = FFT_SIZE) {
    this.size = size;
    this.db = new Float32Array(size / 2 + 1);
    this.#re = new Float32Array(size);
    this.#im = new Float32Array(size);

    // A Hann window. A full-scale sine's bin then reads size / 4 before
    // scaling, half of size / 2 for the window's mean, so dividing by that
    // makes it 0 dB.
    this.#window = Float32Array.from(
      { length: size },
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
    );
    this.#scale = size / 4;

    const bits = Math.log2(size);
    if (!Number.isInteger(bits)) throw new Error("the FFT size has to be a power of two");
    this.#reverse = Uint32Array.from({ length: size }, (_, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      return r;
    });

    this.#cos = Float32Array.from({ length: size / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / size));
    this.#sin = Float32Array.from({ length: size / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / size));
  }

  /** Analyses the `size` samples ending at `end` in `samples`; samples before 0 count as silence. */
  analyse(samples: Float32Array, end: number): Float32Array {
    const n = this.size;
    const re = this.#re;
    const im = this.#im;

    for (let i = 0; i < n; i++) {
      const at = end - n + i;
      const value = at >= 0 && at < samples.length ? samples[at] : 0;
      re[this.#reverse[i]] = value * this.#window[i];
      im[this.#reverse[i]] = 0;
    }

    // Iterative radix-2, in place.
    for (let span = 2; span <= n; span *= 2) {
      const half = span / 2;
      const step = n / span;
      for (let start = 0; start < n; start += span) {
        for (let k = 0; k < half; k++) {
          const wr = this.#cos[k * step];
          const wi = this.#sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }

    for (let k = 0; k <= n / 2; k++) {
      const magnitude = Math.hypot(re[k], im[k]) / this.#scale;
      this.db[k] = magnitude > 0 ? Math.max(20 * Math.log10(magnitude), FLOOR_DB) : FLOOR_DB;
    }
    return this.db;
  }
}
