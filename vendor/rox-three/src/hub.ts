// A fake rox: the signal values rox would send, worked out from a spectrum
// of our own. It follows the guide's "The signal values" as an outside
// author reads it, so a visual previewed on it sees rox's shapes: peaks in a
// -66 to -12 dB window, Response smoothing as an exponential approach, the
// onset, beat and trigger pulses, the threshold's smoothstep gate.

import type { PoolEntry } from "./wire.ts";

const FLOOR_DB = -66;
const MAX_DB = -12;

const ATTACK = [50, 3] as const;
const RELEASE = [12, 1] as const;
const PULSE_DECAY = [16, 1.5] as const;
const ONSET_REF_ATTACK = 2.5;
const ONSET_REF_RELEASE = 2;
const ONSET_FLOOR = 0.15;
const ONSET_MARGIN = 0.12;
const TRIGGER_REARM = 0.75;
const AGGREGATE_RATE_MAX = 8;

const BEAT_AVERAGE = 10;
const BEAT_USUAL = 0.4;
const BEAT_USUAL_FLOOR = 0.006;
const BEAT_PEAK_RELEASE = 0.25;
const BEAT_JUMP = 2;
const BEAT_OVER = 0.05;
const BEAT_FLOOR = 0.35;
const BEAT_REFRACTORY = 0.125;
const BEAT_REARM = 0.9;
/** The hub never steps more than this at once. */
const MAX_DT = 0.1;

export interface Wanted {
  kind: "band" | "level" | "onset" | "beat" | "trigger" | "aggregate";
  name: string;
  low?: number;
  high?: number;
  /** The Signals window's 0 to 100. */
  response?: number;
  threshold?: number;
  /** For an aggregate, the index of the signal it totals. */
  of?: number;
  rate?: number;
}

/**
 * What rox-three's packages ask for: three bands, a level, and a beat on the
 * low band. A beat rather than an onset, since an onset goes quiet on dense
 * music whose kick rings through the band, and a beat fires on it.
 */
export const DEFAULT_POOL: Wanted[] = [
  { kind: "band", low: 30, high: 120, name: "Bass", response: 30 },
  { kind: "band", low: 250, high: 2000, name: "Mids", response: 30 },
  { kind: "band", low: 2000, high: 8000, name: "Highs", response: 30 },
  { kind: "level", name: "Level", response: 30 },
  { kind: "beat", low: 30, high: 120, name: "Kick", response: 30 },
];

/** A rate the Response sets: geometric from its value at 0 to its value at 100. */
export function rate([fast, slow]: readonly [number, number], response: number): number {
  return fast * (slow / fast) ** (response / 100);
}

/** Moves `from` toward `to` by `rate * dt` of the distance, at most all of it. */
export function approach(from: number, to: number, rate: number, dt: number): number {
  return from + (to - from) * Math.min(rate * dt, 1);
}

/** The guide's gate: a smoothstep from the threshold up. */
export function gate(value: number, threshold: number): number {
  if (threshold <= 0) return value;

  const x = Math.min(Math.max((value - threshold) / (1 - threshold), 0), 1);
  return x * x * (3 - 2 * x);
}

/** A peak in dB against a full-scale sine, as a reading from 0 to 1. */
export function reading(db: number): number {
  return Math.min(Math.max((db - FLOOR_DB) / (MAX_DB - FLOOR_DB), 0), 1);
}

interface Slot {
  wanted: Wanted;
  /** The Signals window's 0 to 100. */
  response: number;
  /** 0 to 1. */
  threshold: number;
  /** The shaped output before the gate. */
  value: number;
  average: number;
  armed: boolean;
  /** A beat's usual climb, its held peak, the reading before this one and the seconds since it fired. */
  usual: number;
  held: number;
  previous: number;
  since: number;
}

export class Hub {
  #slots: Slot[];

  constructor(pool: Wanted[] = DEFAULT_POOL) {
    this.#slots = pool.map((wanted) => ({
      wanted,
      response: wanted.response ?? 30,
      threshold: (wanted.threshold ?? (wanted.kind === "trigger" ? 50 : 0)) / 100,
      value: 0,
      average: 0,
      armed: true,
      usual: 0,
      held: 0,
      previous: 0,
      since: BEAT_REFRACTORY,
    }));
  }

  /** The pool line rox would send for this pool. */
  get pool(): PoolEntry[] {
    return this.#slots.map(({ wanted }) => ({
      name: wanted.name,
      kind: wanted.kind,
      low: wanted.low ?? null,
      high: wanted.high ?? null,
    }));
  }

  /**
   * One step of `dt` seconds on a spectrum, each bin in dB against a
   * full-scale sine and `binHz` apart. Returns the values a `signals` line
   * would carry, in pool order.
   */
  step(db: ArrayLike<number>, binHz: number, dt: number): number[] {
    dt = Math.min(dt, MAX_DT);
    const loudestDb = (low: number, high: number) => {
      let loudest = -Infinity;
      for (let k = Math.max(Math.ceil(low / binHz), 1); k * binHz <= high && k < db.length; k++) {
        loudest = Math.max(loudest, db[k]);
      }
      return loudest;
    };
    const peak = (low: number, high: number) => reading(loudestDb(low, high));

    const out: number[] = [];
    for (const slot of this.#slots) {
      const { wanted, response } = slot;

      switch (wanted.kind) {
        case "band":
        case "level": {
          const raw = wanted.kind === "level"
            ? peak(20, 20000)
            : peak(wanted.low ?? 20, wanted.high ?? 20000);
          const toward = raw > slot.value ? rate(ATTACK, response) : rate(RELEASE, response);
          slot.value = approach(slot.value, raw, toward, dt);
          break;
        }

        case "onset": {
          // The test comes before the average moves, so a jump counts whole.
          const raw = peak(wanted.low ?? 20, wanted.high ?? 20000);
          if (slot.armed && raw > ONSET_FLOOR && raw > slot.average + ONSET_MARGIN) {
            slot.value = 1;
            slot.armed = false;
          } else {
            slot.value = approach(slot.value, 0, rate(PULSE_DECAY, response), dt);
            if (raw < slot.average + ONSET_MARGIN / 2) slot.armed = true;
          }
          const toward = raw > slot.average ? ONSET_REF_ATTACK : ONSET_REF_RELEASE;
          slot.average = approach(slot.average, raw, toward, dt);
          break;
        }

        case "beat": {
          // The band without the window's top, so a kick on a master that
          // pins the band at 1 still climbs. Every test comes before the
          // average, the usual climb and the held peak move.
          const raw = Math.max(
            (loudestDb(wanted.low ?? 20, wanted.high ?? 20000) - FLOOR_DB) / (MAX_DB - FLOOR_DB),
            0,
          );
          const climb = Math.max(raw - slot.average, 0);
          const fireAt = BEAT_JUMP * Math.max(slot.usual, BEAT_USUAL_FLOOR);
          slot.since += dt;

          const fires = slot.armed && slot.since >= BEAT_REFRACTORY && climb >= fireAt &&
            raw >= slot.held + BEAT_OVER && raw >= Math.max(BEAT_FLOOR, slot.threshold);
          if (fires) {
            slot.value = 1;
            slot.armed = false;
            slot.since = 0;
          } else {
            slot.value = approach(slot.value, 0, rate(PULSE_DECAY, response), dt);
            if (!slot.armed && slot.since >= BEAT_REFRACTORY && climb < BEAT_REARM * fireAt) {
              slot.armed = true;
            }
          }

          slot.average = approach(slot.average, raw, BEAT_AVERAGE, dt);
          slot.usual = approach(slot.usual, climb, BEAT_USUAL, dt);
          slot.held = Math.max(approach(slot.held, 0, BEAT_PEAK_RELEASE, dt), slot.previous);
          slot.previous = raw;
          break;
        }

        case "trigger": {
          const raw = peak(wanted.low ?? 20, wanted.high ?? 20000);
          if (slot.threshold > 0 && slot.armed && raw >= slot.threshold) {
            slot.value = 1;
            slot.armed = false;
          } else {
            slot.value = approach(slot.value, 0, rate(PULSE_DECAY, response), dt);
            if (raw < slot.threshold * TRIGGER_REARM) slot.armed = true;
          }
          break;
        }

        case "aggregate": {
          const input = out[wanted.of ?? 0] ?? 0;
          const speed = Math.min(Math.max(wanted.rate ?? 1, 0), AGGREGATE_RATE_MAX);
          slot.value = (slot.value + input * speed * dt) % 1;
          break;
        }
      }

      // A trigger's and a beat's threshold is a fire level, and gates nothing.
      const pulse = wanted.kind === "trigger" || wanted.kind === "beat";
      const value = pulse ? slot.value : gate(slot.value, slot.threshold);
      out.push(Math.round(value * 10000) / 10000);
    }
    return out;
  }
}
