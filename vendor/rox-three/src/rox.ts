import type * as THREE from "three/webgpu";

import { Beat } from "./beat.ts";
import { COVER_SIDE, logBin } from "./layout.ts";
import {
  bandOrder,
  BASS_EASE,
  clamp01,
  Eased,
  HIGH_EASE,
  type Kind,
  kindOf,
  LEVEL_EASE,
  MID_EASE,
  Range,
} from "./signals.ts";
import { changedKeys, type Setting, type SettingValue, valuesFor } from "./settings.ts";
import { PointerState } from "./pointer.ts";
import { mean, peak, SpectrumState } from "./spectrum.ts";
import type { Palette, Rox, RoxSignal, Three } from "./visual.ts";
import type { Message, PaletteLine, PoolEntry } from "./wire.ts";

const ONSET_FIRES = 0.15;
const ONSET_JUMP = 0.05;
const BEAT_DECAY = 8;
/** rox stops sending signals a second after playback stops. */
const STALE = 1.0;
const PLAYING_WITHIN = 0.3;
const PLAYING_STALE = 2.0;

/** Must match the bands the packages ask rox for, so both sources mean the same music. */
const SPECTRUM_BANDS = [
  [logBin(30), logBin(120)],
  [logBin(250), logBin(2000)],
  [logBin(2000), logBin(8000)],
  [logBin(30), logBin(16000)],
] as const;
const SPECTRUM_KICK = [logBin(40), logBin(160)] as const;
/** rox's own fade, `EASE_SECS` in rox-design. */
export const PALETTE_EASE = 0.35;

export const DEFAULT_PALETTE: PaletteLine = {
  background: "#121212",
  surface: "#181818",
  text: "#c0c0c0",
  muted: "#808080",
  accent: "#ffb300",
  highlight: "#facc15",
  dark: true,
  stage: null,
  artPrimary: null,
  artSecondary: null,
};

const EASED_KEYS = ["background", "surface", "text", "muted", "accent", "highlight"] as const;
const OPTIONAL_KEYS = ["stage", "artPrimary", "artSecondary"] as const;
type Key = typeof EASED_KEYS[number] | typeof OPTIONAL_KEYS[number] | "ground";
const KEYS: readonly Key[] = [...EASED_KEYS, ...OPTIONAL_KEYS, "ground"];

const HEX = /^#[0-9a-fA-F]{6}$/;

type MutablePalette = { -readonly [K in keyof Palette]: Palette[K] };

type MutableRox = { -readonly [K in keyof Rox]: Rox[K] };

interface Signal extends RoxSignal {
  value: number;
  peak: number;
}

export class RoxState {
  readonly rox: Rox;

  #three: Three;
  #out: MutableRox;

  #kinds: Kind[] = [];
  #bands: number[] = [];
  #signals: Signal[] = [];
  #byName = new Map<string, number>();
  #quiet = Infinity;

  #rising: number[] = [];
  #fresh = false;
  #lastPulse = 0;
  #own = 0;
  #beat = new Beat();
  #ranges = [new Range(), new Range(), new Range(), new Range()];
  #eased = [new Eased(), new Eased(), new Eased(), new Eased()];

  #spectrum: SpectrumState | null = null;

  #time = 0;
  #playingLine: boolean | null = null;
  #movedAgo = Infinity;
  #played = 0;
  #playedFrom: number | null = null;
  #total = 0;
  #totalFrom: number | null = null;

  #pointer: PointerState;

  #declared: readonly Setting[] = [];
  #settings: Record<string, SettingValue> = {};

  #changed = new Set<string>();

  #paletteFrom: Record<Key, THREE.Color>;
  #paletteTo: Record<Key, THREE.Color>;
  #optional: Record<typeof OPTIONAL_KEYS[number], THREE.Color>;
  #darkFrom = 1;
  #paletteAt = PALETTE_EASE;

  constructor(three: Three, width: number, height: number) {
    this.#three = three;

    const colours = () =>
      Object.fromEntries(KEYS.map((key) => [key, new three.Color(DEFAULT_PALETTE.background)])) as Record<
        Key,
        THREE.Color
      >;
    this.#paletteFrom = colours();
    this.#paletteTo = colours();
    this.#optional = {
      stage: new three.Color(),
      artPrimary: new three.Color(),
      artSecondary: new three.Color(),
    };
    for (const key of EASED_KEYS) {
      this.#paletteFrom[key].set(DEFAULT_PALETTE[key]);
      this.#paletteTo[key].set(DEFAULT_PALETTE[key]);
    }

    const palette: MutablePalette = {
      background: new three.Color(DEFAULT_PALETTE.background),
      surface: new three.Color(DEFAULT_PALETTE.surface),
      text: new three.Color(DEFAULT_PALETTE.text),
      muted: new three.Color(DEFAULT_PALETTE.muted),
      accent: new three.Color(DEFAULT_PALETTE.accent),
      highlight: new three.Color(DEFAULT_PALETTE.highlight),
      stage: null,
      ground: new three.Color(DEFAULT_PALETTE.background),
      artPrimary: null,
      artSecondary: null,
      dark: true,
      darkness: 1,
    };
    this.#pointer = new PointerState(three);

    this.#out = {
      bass: 0,
      mid: 0,
      high: 0,
      level: 0,
      beat: 0,
      hit: false,
      signals: this.#signals,
      signal: (which) => this.#signal(which),
      time: 0,
      playing: false,
      phase: 0,
      palette,
      cover: null,
      spectrum: null,
      pointer: this.#pointer,
      width,
      height,
      settings: this.#settings,
      dt: 0,
      frame: 0,
      elapsed: 0,
    };
    this.rox = this.#out;
  }

  resize(width: number, height: number): void {
    this.#out.width = width;
    this.#out.height = height;
  }

  declare(settings: readonly Setting[]): void {
    this.#declared = settings;
    this.#apply(valuesFor(settings, this.#settings), false);
  }

  takeSettings(values: Readonly<Record<string, unknown>> | null): void {
    this.#apply(valuesFor(this.#declared, values), true);
  }

  changedSettings(): string[] {
    const keys = [...this.#changed];
    this.#changed.clear();
    return keys;
  }

  #apply(next: Record<string, SettingValue>, note: boolean): void {
    if (note) { for (const key of changedKeys(this.#settings, next)) this.#changed.add(key); }

    // The object the visual holds stays the same object.
    for (const key of Object.keys(this.#settings)) {
      if (!(key in next)) delete this.#settings[key];
    }
    Object.assign(this.#settings, next);
  }

  take(message: Message): void {
    switch (message.type) {
      case "pool":
        this.#pool(message.entries);
        break;

      case "signals":
        this.#readings(message.values, message.time, message.playing);
        break;

      case "pointer":
        this.#pointer.take(message.kind, message.x, message.y, message.button, message.dx, message.dy);
        break;

      case "palette":
        this.#palette(message.palette);
        break;

      case "settings":
        this.takeSettings(message.values);
        break;

      default:
        break;
    }
  }

  /** rox writes the cover top row first, and three's UVs read a DataTexture bottom row first. */
  cover(pixels: Uint8Array | null): void {
    if (pixels === null) {
      this.#out.cover = null;
      return;
    }

    const texture = this.#out.cover ?? this.#newCover();
    const data = texture.image.data as Uint8Array;
    const row = COVER_SIDE * 4;

    for (let y = 0; y < COVER_SIDE; y++) {
      data.set(pixels.subarray(y * row, (y + 1) * row), (COVER_SIDE - 1 - y) * row);
    }
    texture.needsUpdate = true;
    this.#out.cover = texture;
  }

  lendSpectrum(): void {
    this.#spectrum ??= new SpectrumState(this.#three);
    this.#out.spectrum = this.#spectrum.out;
  }

  spectrum(log: ArrayLike<number>, linear: ArrayLike<number>, playing: boolean): void {
    this.lendSpectrum();
    this.#spectrum!.take(log, linear, playing);
  }

  step(dt: number): Rox {
    const out = this.#out;
    this.#quiet += dt;
    this.#movedAgo += dt;

    out.dt = dt;
    out.elapsed += dt;
    out.frame += 1;

    const stale = this.#quiet > STALE;
    const value = (i: number | undefined) =>
      i === undefined || stale ? 0 : clamp01(this.#signals[i]?.value ?? 0);
    const levelAt = this.#kinds.findIndex((kind) => kind.is === "level");
    const spectrum = this.#spectrum;
    spectrum?.step(dt);

    let pulse = 0;
    this.#signals.forEach((signal, i) => {
      signal.peak = this.#fresh ? this.#rising[i] ?? signal.value : signal.value;
      if (this.#kinds[i]?.is === "pulse") pulse = Math.max(pulse, signal.peak);
    });
    this.#fresh = false;
    if (stale) pulse = 0;

    let raw: number[];
    let level: number;
    let kick: number;
    let loudest: number;
    if (spectrum !== null) {
      const row = spectrum.out.log;
      raw = SPECTRUM_BANDS.slice(0, 3).map(([from, to]) => mean(row, from, to));
      level = mean(row, SPECTRUM_BANDS[3][0], SPECTRUM_BANDS[3][1]);
      kick = mean(spectrum.rawLog, SPECTRUM_KICK[0], SPECTRUM_KICK[1]);
      loudest = peak(spectrum.rawLog, 0, spectrum.rawLog.length);
    } else {
      raw = [value(this.#bands[0]), value(this.#bands[1]), value(this.#bands[2])];
      level = levelAt >= 0 ? value(levelAt) : Math.max(...raw);
      kick = raw[0];
      loudest = level;
    }
    const adapted = [...raw, level].map((v, i) => this.#ranges[i].adapt(v, dt));

    const onset = pulse >= ONSET_FIRES && pulse > this.#lastPulse + ONSET_JUMP;
    this.#lastPulse = pulse;

    const own = this.#beat.step({ low: kick, level: loudest, place: adapted[0], onset }, dt);
    this.#own = Math.max(this.#own * (1 - Math.min(BEAT_DECAY * dt, 1)), own);

    out.bass = this.#eased[0].toward(adapted[0], BASS_EASE, dt);
    out.mid = this.#eased[1].toward(adapted[1], MID_EASE, dt);
    out.high = this.#eased[2].toward(adapted[2], HIGH_EASE, dt);
    out.level = this.#eased[3].toward(adapted[3], LEVEL_EASE, dt);
    out.beat = Math.max(pulse, this.#own);
    out.hit = onset || own > 0;

    out.time = this.#time;
    out.playing = this.#playingLine !== null
      ? this.#playingLine && this.#quiet < PLAYING_STALE
      : this.#movedAgo < PLAYING_WITHIN;
    out.phase = this.#kinds.some((kind) => kind.is === "total") ? this.#total : this.#played;

    this.#stepPalette(dt);
    this.#pointer.step(out.width / Math.max(out.height, 1));

    return out;
  }

  #signal(which: string | number): number {
    const i = typeof which === "number" ? which : this.#byName.get(which);
    return i === undefined ? 0 : this.#signals[i]?.value ?? 0;
  }

  #pool(entries: PoolEntry[]): void {
    this.#kinds = entries.map(kindOf);
    this.#bands = bandOrder(this.#kinds);

    // The array the visual holds stays the same array.
    this.#signals.length = 0;
    this.#rising = [];
    this.#fresh = false;
    this.#byName.clear();
    entries.forEach((entry, i) => {
      this.#signals.push({
        name: entry.name,
        kind: entry.kind ?? "",
        low: entry.low,
        high: entry.high,
        value: 0,
        peak: 0,
      });
      if (!this.#byName.has(entry.name)) this.#byName.set(entry.name, i);
    });

    this.#totalFrom = null;
  }

  #readings(values: number[], time: number, playing: boolean | null): void {
    this.#playingLine = playing;

    values.forEach((value, i) => {
      const signal = this.#signals[i];
      if (signal === undefined) return;

      this.#rising[i] = this.#fresh ? Math.max(this.#rising[i] ?? 0, value) : value;
      signal.value = value;
    });
    this.#fresh = true;

    if (this.#playedFrom !== null) {
      const moved = time - this.#playedFrom;
      if (moved > 0 && moved < 0.25) this.#played += moved;
      if (moved !== 0) this.#movedAgo = 0;
    }
    this.#playedFrom = time;

    // rox wraps a total at 1, and the phase carries on past it.
    const totalAt = this.#kinds.findIndex((kind) => kind.is === "total");
    const now = values[totalAt];
    if (totalAt >= 0 && now !== undefined) {
      if (this.#totalFrom !== null) {
        const delta = now - this.#totalFrom + 0.5;
        this.#total += delta - Math.floor(delta) - 0.5;
      } else if (this.#total === 0) {
        this.#total = now;
      }
      this.#totalFrom = now;
    }

    this.#time = time;
    this.#quiet = 0;
  }

  #palette(line: PaletteLine): void {
    const palette = this.#out.palette as MutablePalette;
    const from = this.#paletteFrom;
    const to = this.#paletteTo;

    for (const key of EASED_KEYS) {
      from[key].copy(palette[key]);
      if (HEX.test(line[key])) to[key].set(line[key]);
    }

    for (const key of OPTIONAL_KEYS) {
      const hex = line[key];
      if (hex === null || !HEX.test(hex)) {
        palette[key] = null;
        continue;
      }

      from[key].copy(palette[key] ?? (key === "stage" ? palette.ground : palette.accent));
      to[key].set(hex);
      palette[key] = this.#optional[key].copy(from[key]);
    }

    from.ground.copy(palette.ground);
    to.ground.copy(palette.stage !== null ? to.stage : to.background);

    palette.dark = line.dark;
    this.#darkFrom = palette.darkness;
    this.#paletteAt = 0;
  }

  #stepPalette(dt: number): void {
    if (this.#paletteAt >= PALETTE_EASE) return;

    this.#paletteAt = Math.min(this.#paletteAt + dt, PALETTE_EASE);
    const t = this.#paletteAt / PALETTE_EASE;
    const eased = t * t * (3 - 2 * t);

    const palette = this.#out.palette as MutablePalette;
    for (const key of [...EASED_KEYS, "ground"] as const) {
      palette[key].lerpColors(this.#paletteFrom[key], this.#paletteTo[key], eased);
    }
    for (const key of OPTIONAL_KEYS) {
      palette[key]?.lerpColors(this.#paletteFrom[key], this.#paletteTo[key], eased);
    }
    palette.darkness = this.#darkFrom + ((palette.dark ? 1 : 0) - this.#darkFrom) * eased;
  }

  #newCover(): THREE.DataTexture {
    const three = this.#three;
    const texture = new three.DataTexture(
      new Uint8Array(COVER_SIDE * COVER_SIDE * 4),
      COVER_SIDE,
      COVER_SIDE,
      three.RGBAFormat,
      three.UnsignedByteType,
    );

    texture.colorSpace = three.SRGBColorSpace;
    texture.magFilter = three.LinearFilter;
    texture.minFilter = three.LinearFilter;
    return texture;
  }
}
