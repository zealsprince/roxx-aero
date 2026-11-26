// Turning the user's pool into bass, mid, high and level. The rules are
// Ember's (its src/wire.rs), ported: what a signal is comes from its `kind`,
// with the names rox words itself as the fallback; bands sort by their low
// frequency; each value is spread over its own recent range and then eased.

import type { PoolEntry } from "./wire.ts";

export type Kind =
  | { is: "band"; low: number }
  | { is: "level" }
  | { is: "pulse" }
  | { is: "total" }
  /** A name the user typed, or a kind this host doesn't know: a plain value. */
  | { is: "named" };

/** The lower frequency in a name rox worded, `band 30-120 Hz`. */
function lowerHz(name: string): number | null {
  const rest = name.split(" ")[1];
  if (rest === undefined) return null;

  const low = Number.parseFloat(rest.split("-")[0]);
  return Number.isFinite(low) ? low : null;
}

export function kindOf(entry: PoolEntry): Kind {
  const name = entry.name;

  if (entry.kind !== null) {
    switch (entry.kind) {
      case "band":
        return { is: "band", low: entry.low ?? lowerHz(name) ?? 0 };

      case "level":
        return { is: "level" };

      case "onset":
      case "trigger":
      case "beat":
        return { is: "pulse" };

      case "aggregate":
        return { is: "total" };

      default:
        return { is: "named" };
    }
  }

  // An entry with no kind comes from an older rox, which said it in the name.
  const low = name.startsWith("band ") ? lowerHz(name) : null;
  if (low !== null) return { is: "band", low };
  if (name === "level") return { is: "level" };
  if (name.startsWith("onset ") || name.startsWith("beat ") || name.startsWith("trigger ")) {
    return { is: "pulse" };
  }
  if (name.startsWith("total of ")) return { is: "total" };
  return { is: "named" };
}

/**
 * The pool indices that feed bass, mid and high: the bands by their lower
 * frequency, or with no bands at all, the first three plain values.
 */
export function bandOrder(kinds: Kind[]): number[] {
  const bands = kinds
    .flatMap((kind, i) => kind.is === "band" ? [{ low: kind.low, i }] : [])
    .sort((a, b) => a.low - b.low)
    .map((band) => band.i);

  if (bands.length > 0) return bands.slice(0, 3);
  return kinds.flatMap((kind, i) => kind.is === "named" ? [i] : []).slice(0, 3);
}

/** How much of an input is its place in its own recent range rather than its value. */
export const ADAPT = 0.5;
/** How fast the ceiling falls back after a peak, and the floor climbs after a dip, in seconds. */
export const CEILING_FALL = 12;
export const FLOOR_RISE = 8;
/** How fast the floor follows a drop, so a quiet passage after a loud one reads quiet at once. */
export const FLOOR_FALL = 0.5;
/** The narrowest range an input is spread over, so a held note's wobble isn't blown up. */
export const SPAN = 0.25;

const toward = (from: number, to: number, tau: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-dt / tau));

/** One input's recent range, the low and high it has moved between. */
export class Range {
  floor = 0;
  ceiling = 0;

  /** `value` with ADAPT of it replaced by its place in the range, after the range takes it in. */
  adapt(value: number, dt: number): number {
    this.ceiling = value > this.ceiling ? value : toward(this.ceiling, value, CEILING_FALL, dt);
    this.floor = toward(this.floor, value, value < this.floor ? FLOOR_FALL : FLOOR_RISE, dt);

    const span = Math.max(this.ceiling - this.floor, SPAN);
    const place = clamp01((value - this.floor) / span);
    return value + (place - value) * ADAPT;
  }
}

/** Rising and falling time constants in seconds. rox has already smoothed each signal, so these are short. */
export type Ease = readonly [rise: number, fall: number];

export const BASS_EASE: Ease = [0.04, 0.35];
export const MID_EASE: Ease = [0.08, 0.6];
export const HIGH_EASE: Ease = [0.04, 0.25];
export const LEVEL_EASE: Ease = [0.04, 0.4];

/** One input on its way out: quick to rise, slower to fall. */
export class Eased {
  value = 0;

  toward(target: number, [rise, fall]: Ease, dt: number): number {
    const to = Number.isFinite(target) ? clamp01(target) : 0;
    const tau = to > this.value ? rise : fall;

    this.value += (to - this.value) * (1 - Math.exp(-dt / Math.max(tau, 1e-3)));
    return this.value;
  }
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
}
