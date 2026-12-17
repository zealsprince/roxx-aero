export interface CoverHello {
  fd: number | null;
  handle: number | null;
  width: number;
  height: number;
}

export interface SpectrumHello {
  fd: number | null;
  handle: number | null;
  bytes: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface PoolEntry {
  name: string;
  kind: string | null;
  low: number | null;
  high: number | null;
}

export interface PaletteLine {
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  highlight: string;
  dark: boolean;
  stage: string | null;
  artPrimary: string | null;
  artSecondary: string | null;
}

export type Message =
  | {
    type: "hello";
    width: number;
    height: number;
    handle: number;
    frames: Size | null;
    settings: Record<string, unknown> | null;
    cover: CoverHello | null;
    spectrum: SpectrumHello | null;
    maxFps: number | null;
  }
  | { type: "size"; width: number; height: number }
  | { type: "settings"; values: Record<string, unknown> }
  | { type: "pool"; entries: PoolEntry[] }
  | { type: "signals"; values: number[]; time: number; playing: boolean | null }
  | {
    type: "pointer";
    kind: string;
    x: number | null;
    y: number | null;
    button: string | null;
    dx: number;
    dy: number;
  }
  | { type: "palette"; palette: PaletteLine }
  | { type: "cover"; seq: number | null }
  | { type: "pause"; paused: boolean }
  | { type: "maxFps"; fps: number | null }
  | { type: "unknown" };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const str = (value: unknown): string | null => typeof value === "string" ? value : null;

function size(value: unknown): Size | null {
  if (!isObject(value)) return null;
  const width = num(value.width);
  const height = num(value.height);
  return width !== null && height !== null && Number.isInteger(width) && Number.isInteger(height)
    ? { width, height }
    : null;
}

/** Null for no limit, which is also what a value that isn't a rate means. */
function limit(value: unknown): number | null {
  const fps = num(value);
  return fps !== null && fps > 0 ? fps : null;
}

export function parse(line: string): Message {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return { type: "unknown" };
  }
  if (!isObject(json)) return { type: "unknown" };

  if ("hello" in json) {
    const cover = isObject(json.cover)
      ? {
        fd: num(json.cover.fd),
        handle: num(json.cover.handle),
        width: num(json.cover.width) ?? 0,
        height: num(json.cover.height) ?? 0,
      }
      : null;
    const spectrum = isObject(json.spectrum)
      ? { fd: num(json.spectrum.fd), handle: num(json.spectrum.handle), bytes: num(json.spectrum.bytes) ?? 0 }
      : null;

    return {
      type: "hello",
      width: num(json.width) ?? 0,
      height: num(json.height) ?? 0,
      handle: num(json.handle) ?? 0,
      frames: size(json.frames),
      settings: isObject(json.settings) ? json.settings : null,
      cover,
      spectrum,
      maxFps: limit(json.max_fps),
    };
  }

  if ("size" in json) {
    const told = size(json.size);
    return told === null ? { type: "unknown" } : { type: "size", ...told };
  }

  if (isObject(json.settings)) return { type: "settings", values: json.settings };

  if (Array.isArray(json.pool)) {
    const entries = json.pool.filter(isObject).map((entry) => ({
      name: str(entry.name) ?? "",
      kind: str(entry.kind),
      low: num(entry.low),
      high: num(entry.high),
    }));
    return { type: "pool", entries };
  }

  if (Array.isArray(json.signals)) {
    const values = json.signals.map((value) => num(value) ?? 0);
    const playing = typeof json.playing === "boolean" ? json.playing : null;
    return { type: "signals", values, time: num(json.time) ?? 0, playing };
  }

  if (isObject(json.pointer) && typeof json.pointer.kind === "string") {
    return {
      type: "pointer",
      kind: json.pointer.kind,
      x: num(json.pointer.x),
      y: num(json.pointer.y),
      button: str(json.pointer.button),
      dx: num(json.pointer.dx) ?? 0,
      dy: num(json.pointer.dy) ?? 0,
    };
  }

  if (isObject(json.palette)) {
    const p = json.palette;
    return {
      type: "palette",
      palette: {
        background: str(p.background) ?? "",
        surface: str(p.surface) ?? "",
        text: str(p.text) ?? "",
        muted: str(p.muted) ?? "",
        accent: str(p.accent) ?? "",
        highlight: str(p.highlight) ?? "",
        dark: p.dark !== false,
        stage: str(p.stage),
        artPrimary: str(p.art_primary),
        artSecondary: str(p.art_secondary),
      },
    };
  }

  if ("cover" in json && (json.cover === null || num(json.cover) !== null)) {
    return { type: "cover", seq: num(json.cover) };
  }

  if (typeof json.pause === "boolean") return { type: "pause", paused: json.pause };

  if ("max_fps" in json) return { type: "maxFps", fps: limit(json.max_fps) };

  return { type: "unknown" };
}

export class Lines {
  #pending: Uint8Array[] = [];
  #decoder = new TextDecoder();

  push(chunk: Uint8Array): string[] {
    const lines: string[] = [];
    let start = 0;

    for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, start)) {
      this.#pending.push(chunk.subarray(start, at));
      lines.push(this.#decoder.decode(concat(this.#pending)));
      this.#pending = [];
      start = at + 1;
    }

    // The tail is copied, since a stream may reuse its chunk.
    if (start < chunk.length) this.#pending.push(chunk.slice(start));
    return lines;
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];

  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
