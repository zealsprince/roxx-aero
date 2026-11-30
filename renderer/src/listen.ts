export const LOW_HZ = 40;
export const HIGH_HZ = 8000;
export const WIDTH = 96;

const CEILING_MIN = 0.35;
const CEILING_FALL = 0.12;
const FLOOR = 0.1;
const REST_EASE = 1.5;
const SLOW = 0.8;

export function binAt(x: number): number {
  const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** x;
  return (128 * Math.log(hz / 20)) / Math.log(1000) - 0.5;
}

export function liftAt(x: number): number {
  const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** x;
  return 0.056 * Math.log2(hz / 1000);
}

export function restingAt(x: number, t: number): number {
  return 0.32 + 0.16 * Math.sin(x * 9.4 + t * 0.35) + 0.1 * Math.sin(x * 23 - t * 0.6 + 1.3);
}

export class Listener {
  readonly row = new Float32Array(WIDTH);
  readonly fresh = new Float32Array(WIDTH);
  rest = 1;

  #slow = new Float32Array(WIDTH);

  #ceiling = CEILING_MIN;
  #heard = new Float32Array(WIDTH);
  #bins = Float32Array.from({ length: WIDTH }, (_, i) => binAt(i / (WIDTH - 1)));
  #lifts = Float32Array.from({ length: WIDTH }, (_, i) => liftAt(i / (WIDTH - 1)));

  update(log: ArrayLike<number> | null, playing: boolean, dt: number, elapsed: number, response = 1): void {
    const listening = log !== null && playing;
    this.rest += ((listening ? 0 : 1) - this.rest) * Math.min(dt / REST_EASE * 3, 1);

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

  at(x: number): number {
    return sample(this.row, x);
  }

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
