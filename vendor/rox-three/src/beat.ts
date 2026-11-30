import { smoothstep } from "./signals.ts";

const FAST = 0.01;
const SLOW = 0.1;
const USUAL = 2.5;

const JUMP = 2.0;
const REARM = 0.9;
const MIN_CLIMB = 0.015;
const USUAL_FLOOR = 0.006;
const WARM = 0.5;
export const REFRACTORY = 0.125;

const LEVEL_GATE = [0.35, 0.5] as const;
const PLACE_GATE = [0.35, 0.55] as const;

const WEAKEST = 0.45;

export interface Reading {
  low: number;
  level: number;
  place: number;
  onset: boolean;
}

export class Beat {
  #fast = 0;
  #slow = 0;
  #usual = 0;
  #since = 0;
  #age = 0;
  #armed = false;
  #started = false;

  step(reading: Reading, dt: number): number {
    const ease = (tau: number) => 1 - Math.exp(-dt / tau);
    const low = Number.isFinite(reading.low) ? Math.min(Math.max(reading.low, 0), 1) : 0;

    if (!this.#started) {
      this.#fast = low;
      this.#slow = low;
      this.#usual = 0;
      this.#since = REFRACTORY;
      this.#age = 0;
      this.#armed = true;
      this.#started = true;
      return 0;
    }

    this.#since += dt;
    this.#age += dt;
    this.#fast += (low - this.#fast) * ease(FAST);
    const climb = Math.max(this.#fast - this.#slow, 0);
    this.#slow += (this.#fast - this.#slow) * ease(SLOW);

    const usual = Math.max(this.#usual, USUAL_FLOOR);
    this.#usual += (climb - this.#usual) * ease(USUAL);
    const ratio = climb / usual;

    if (reading.onset) {
      this.#since = 0;
      this.#armed = false;
      return 0;
    }

    if (!this.#armed) {
      this.#armed = ratio < REARM && this.#since >= REFRACTORY;
      return 0;
    }
    if (ratio < JUMP || climb < MIN_CLIMB || this.#since < REFRACTORY || this.#age < WARM) {
      return 0;
    }

    const gate = smoothstep(LEVEL_GATE[0], LEVEL_GATE[1], reading.level) *
      smoothstep(PLACE_GATE[0], PLACE_GATE[1], reading.place);
    if (gate <= 0) return 0;

    this.#since = 0;
    this.#armed = false;

    return Math.min(WEAKEST + (ratio - JUMP) * 0.1, 1) * gate;
  }
}
