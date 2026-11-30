import type { PoolEntry } from "./wire.ts";

export type Kind =
  | { is: "band"; low: number }
  | { is: "level" }
  | { is: "pulse" }
  | { is: "total" }
  | { is: "named" };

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

export function bandOrder(kinds: Kind[]): number[] {
  const bands = kinds
    .flatMap((kind, i) => kind.is === "band" ? [{ low: kind.low, i }] : [])
    .sort((a, b) => a.low - b.low)
    .map((band) => band.i);

  if (bands.length > 0) return bands.slice(0, 3);
  return kinds.flatMap((kind, i) => kind.is === "named" ? [i] : []).slice(0, 3);
}

export const ADAPT = 0.5;
export const CEILING_FALL = 12;
export const FLOOR_RISE = 8;
export const FLOOR_FALL = 0.5;
export const SPAN = 0.25;

const toward = (from: number, to: number, tau: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-dt / tau));

export class Range {
  floor = 0;
  ceiling = 0;

  adapt(value: number, dt: number): number {
    this.ceiling = value > this.ceiling ? value : toward(this.ceiling, value, CEILING_FALL, dt);
    this.floor = toward(this.floor, value, value < this.floor ? FLOOR_FALL : FLOOR_RISE, dt);

    const span = Math.max(this.ceiling - this.floor, SPAN);
    const place = clamp01((value - this.floor) / span);
    return value + (place - value) * ADAPT;
  }
}

export type Ease = readonly [rise: number, fall: number];

export const BASS_EASE: Ease = [0.04, 0.35];
export const MID_EASE: Ease = [0.08, 0.6];
export const HIGH_EASE: Ease = [0.04, 0.25];
export const LEVEL_EASE: Ease = [0.04, 0.4];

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
