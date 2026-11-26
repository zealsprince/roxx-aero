// The `rox` object a visual reads, kept from rox's lines. Everything here is
// pure but for the three it's handed, so the host, the headless preview and
// the browser page all run the same rules.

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
import { mean, peak, SpectrumState } from "./spectrum.ts";
import type { Palette, Pointer, Rox, RoxSignal, Three } from "./visual.ts";
import type { Message, PaletteLine, PoolEntry } from "./wire.ts";

/** A pulse from rox this high, jumping up, counts as its onset firing. */
const ONSET_FIRES = 0.15;
/** How far a pulse has to jump over the last frame's to count as a new hit. */
const ONSET_JUMP = 0.05;
/** How fast the host's own beat falls back, per second: about rox's onset at Response 30. */
const BEAT_DECAY = 8;
/** With no signals line for this long, the readings count as silence: rox stops sending a second after playback stops. */
const STALE = 1.0;
/** The position has to have moved this recently for music to count as playing, for a rox that doesn't say. */
const PLAYING_WITHIN = 0.3;
/**
 * A rox that says whether it plays keeps sending lines while it does, one a
 * paint. With none for this long the last `playing: true` is stale, as after
 * a pause that playback stopped during.
 */
const PLAYING_STALE = 2.0;

/**
 * The spectrum's log bins behind bass, mid, high and level: the bands the
 * packages ask rox for, so the two sources mean the same music. Each is a
 * mean over its bins, which a loud master pins far less than the pool's
 * loudest-bin peak, since the band's skirts still move under a clipped top.
 */
const SPECTRUM_BANDS = [
  [logBin(30), logBin(120)],
  [logBin(250), logBin(2000)],
  [logBin(2000), logBin(8000)],
  [logBin(30), logBin(16000)],
] as const;
/** The host's beat listens to the kick's range, a little wider than the bass band. */
const SPECTRUM_KICK = [logBin(40), logBin(160)] as const;
/** A palette change eases over this many seconds, so a theme switch doesn't snap. */
const PALETTE_EASE = 0.6;

/** rox's dark theme, the palette until a `palette` line says otherwise. */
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

  /** Each signal's highest value since the last frame. */
  #rising: number[] = [];
  /** Whether a signals line came since the last frame. */
  #fresh = false;
  #lastPulse = 0;
  #own = 0;
  #beat = new Beat();
  #ranges = [new Range(), new Range(), new Range(), new Range()];
  #eased = [new Eased(), new Eased(), new Eased(), new Eased()];

  #spectrum: SpectrumState | null = null;

  #time = 0;
  /** What the newest signals line said of playback, or null from a rox that doesn't say. */
  #playingLine: boolean | null = null;
  #movedAgo = Infinity;
  #played = 0;
  #playedFrom: number | null = null;
  #total = 0;
  #totalFrom: number | null = null;

  #pressed = false;

  #declared: readonly Setting[] = [];
  #settings: Record<string, SettingValue> = {};
  /** Keys changed since the host last asked, for the visual's `settings` hook. */
  #changed = new Set<string>();

  #paletteFrom: Record<string, THREE.Color>;
  #paletteTo: Record<string, THREE.Color>;
  #paletteAt = PALETTE_EASE;

  constructor(three: Three, width: number, height: number) {
    this.#three = three;

    const colours = (line: PaletteLine) =>
      Object.fromEntries(EASED_KEYS.map((key) => [key, new three.Color(line[key])]));
    this.#paletteFrom = colours(DEFAULT_PALETTE);
    this.#paletteTo = colours(DEFAULT_PALETTE);

    const palette: MutablePalette = {
      background: new three.Color(DEFAULT_PALETTE.background),
      surface: new three.Color(DEFAULT_PALETTE.surface),
      text: new three.Color(DEFAULT_PALETTE.text),
      muted: new three.Color(DEFAULT_PALETTE.muted),
      accent: new three.Color(DEFAULT_PALETTE.accent),
      highlight: new three.Color(DEFAULT_PALETTE.highlight),
      stage: null,
      artPrimary: null,
      artSecondary: null,
      dark: true,
    };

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
      pointer: null,
      width,
      height,
      settings: this.#settings,
      dt: 0,
      frame: 0,
      elapsed: 0,
    };
    this.rox = this.#out;
  }

  /** The picture's new size, after the host has resized what it draws into. */
  resize(width: number, height: number): void {
    this.#out.width = width;
    this.#out.height = height;
  }

  /**
   * The settings the manifest declares. Every key gets its default, or the
   * value it held before when the new declaration still takes it, as rox
   * holds a target's stored values to a manifest that changed.
   */
  declare(settings: readonly Setting[]): void {
    this.#declared = settings;
    this.#apply(valuesFor(settings, this.#settings), false);
  }

  /**
   * The whole set of settings, from hello or a settings line, held to the
   * declaration: a key it doesn't name is left out, and a value it doesn't
   * take reads as the default. rox has done that already, so this only
   * matters for a host that isn't rox.
   */
  takeSettings(values: Readonly<Record<string, unknown>> | null): void {
    this.#apply(valuesFor(this.#declared, values), true);
  }

  /** The keys changed since the last call, and none until the next change. */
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

  /** Takes one of rox's lines in. Lines arrive between frames, any number of them. */
  take(message: Message): void {
    switch (message.type) {
      case "pool":
        this.#pool(message.entries);
        break;

      case "signals":
        this.#readings(message.values, message.time, message.playing);
        break;

      case "pointer":
        this.#pointer(message.kind, message.x, message.y);
        break;

      case "palette":
        this.#palette(message.palette);
        break;

      case "settings":
        this.takeSettings(message.values);
        break;

      default:
        // hello, size, cover and pause belong to the host.
        break;
    }
  }

  /**
   * The cover's 256 by 256 RGBA pixels as rox wrote them, top row first, or
   * null for no cover. The texture keeps them bottom row first, the way
   * three's UVs read a DataTexture, so a cover shows upright.
   */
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

  /**
   * rox lent the spectrum: `rox.spectrum` is there from now on, all zeros
   * until the first rows, and bass, mid, high, level and the host's own beat
   * read it instead of the pool.
   */
  lendSpectrum(): void {
    this.#spectrum ??= new SpectrumState(this.#three);
    this.#out.spectrum = this.#spectrum.out;
  }

  /** The newest rows from the spectrum mapping, each 0 to 1, and whether music played as rox wrote them. */
  spectrum(log: ArrayLike<number>, linear: ArrayLike<number>, playing: boolean): void {
    this.lendSpectrum();
    this.#spectrum!.take(log, linear, playing);
  }

  /** Moves everything on by `dt` seconds, for the frame about to be drawn. */
  step(dt: number): Rox {
    const out = this.#out;
    this.#quiet += dt;
    this.#movedAgo += dt;

    out.dt = dt;
    out.elapsed += dt;
    out.frame += 1;

    // Raw readings, or silence once the lines have stopped.
    const stale = this.#quiet > STALE;
    const value = (i: number | undefined) =>
      i === undefined || stale ? 0 : clamp01(this.#signals[i]?.value ?? 0);
    const levelAt = this.#kinds.findIndex((kind) => kind.is === "level");
    const spectrum = this.#spectrum;
    spectrum?.step(dt);

    // A pulse can come and go between two frames, so each signal's peak is
    // the highest since the last frame. With no line since, it's the newest.
    let pulse = 0;
    this.#signals.forEach((signal, i) => {
      signal.peak = this.#fresh ? this.#rising[i] ?? signal.value : signal.value;
      if (this.#kinds[i]?.is === "pulse") pulse = Math.max(pulse, signal.peak);
    });
    this.#fresh = false;
    if (stale) pulse = 0;

    // The bands from the spectrum when rox lends it, smoothed already, or
    // from the pool, which rox has smoothed. The beat reads the spectrum's
    // rows before smoothing, as rox's own onset reads the band.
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

    // rox's onset fired when its pulse jumps, not while it decays.
    const onset = pulse >= ONSET_FIRES && pulse > this.#lastPulse + ONSET_JUMP;
    this.#lastPulse = pulse;

    // The beat's gate wants the loudest bin, the pool level's own measure,
    // so quiet music stays calm whichever source the bands come from.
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

    // The first line after a frame starts the peaks again, and the ones
    // after it keep the highest.
    values.forEach((value, i) => {
      const signal = this.#signals[i];
      if (signal === undefined) return;

      this.#rising[i] = this.#fresh ? Math.max(this.#rising[i] ?? 0, value) : value;
      signal.value = value;
    });
    this.#fresh = true;

    // The position moving is music playing. A jump bigger than a few frames
    // is a seek, which plays nothing.
    if (this.#playedFrom !== null) {
      const moved = time - this.#playedFrom;
      if (moved > 0 && moved < 0.25) this.#played += moved;
      if (moved !== 0) this.#movedAgo = 0;
    }
    this.#playedFrom = time;

    // rox wraps a total at 1. The phase carries on past it instead of
    // snapping back.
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

  #pointer(kind: string, x: number | null, y: number | null): void {
    if (kind === "leave") {
      this.#out.pointer = null;
      this.#pressed = false;
      return;
    }

    if (kind === "down") this.#pressed = true;
    if (kind === "up") this.#pressed = false;

    const at = x !== null && y !== null ? { x: clamp01(x), y: clamp01(y) } : this.#out.pointer;
    if (at !== null) this.#out.pointer = { x: at.x, y: at.y, down: this.#pressed } as Pointer;
  }

  #palette(line: PaletteLine): void {
    const palette = this.#out.palette as MutablePalette;
    const three = this.#three;

    // A change mid-ease starts from wherever the colours are now.
    for (const key of EASED_KEYS) {
      this.#paletteFrom[key].copy(palette[key]);
      if (HEX.test(line[key])) this.#paletteTo[key].set(line[key]);
    }
    this.#paletteAt = 0;

    for (const key of OPTIONAL_KEYS) {
      const hex = line[key];
      palette[key] = hex !== null && HEX.test(hex) ? new three.Color(hex) : null;
    }
    palette.dark = line.dark;
  }

  #stepPalette(dt: number): void {
    if (this.#paletteAt >= PALETTE_EASE) return;

    this.#paletteAt = Math.min(this.#paletteAt + dt, PALETTE_EASE);
    const t = this.#paletteAt / PALETTE_EASE;
    const eased = t * t * (3 - 2 * t);

    const palette = this.#out.palette as MutablePalette;
    for (const key of EASED_KEYS) {
      palette[key].lerpColors(this.#paletteFrom[key], this.#paletteTo[key], eased);
    }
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
