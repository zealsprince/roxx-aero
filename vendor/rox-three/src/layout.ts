// rox's blocks of shared memory, byte for byte as the renderer guide lays
// them out: the frame mapping this host writes, and the cover and spectrum
// mappings it only reads. Little-endian throughout. Nothing here touches the
// OS, so the tests run the protocol against plain buffers.

export const FRAME_MAGIC = "RXF1";
export const FRAME_VERSION = 1;
/** The header's length and the layout's page, on every platform. */
export const PAGE = 4096;
/** A frame's pixels start this far into its slot. */
export const PIXELS = 64;
export const SLOTS = 2;

export const COVER_MAGIC = "RXC1";
export const COVER_VERSION = 1;
export const COVER_SIDE = 256;
export const COVER_PIXELS = COVER_SIDE * COVER_SIDE * 4;
export const COVER_BYTES = roundUp(PIXELS + COVER_PIXELS);

export const SPECTRUM_MAGIC = "RXS1";
export const SPECTRUM_VERSION = 1;
/** One page. A later layout only adds rows past the ones read here. */
export const SPECTRUM_BYTES = 4096;
export const LOG_BINS = 128;
export const LINEAR_BINS = 512;
/** The log row runs evenly in pitch from 20 Hz to 20 kHz. */
export const LOG_LOW_HZ = 20;
export const LOG_HIGH_HZ = 20000;
/** 44,100 / 2048: the linear row means the same frequencies at every sample rate. */
export const LINEAR_BIN_HZ = 44100 / 2048;
/** Bit 0 of the flags is set while music plays. */
export const PLAYING_FLAG = 1;

/** The spectrum header's fields, as the guide's table places them. */
const SP = {
  seq: 8,
  flags: 24,
  logBins: 36,
  linearBins: 48,
  logAt: 64,
  linearAt: 68,
} as const;
/** The guide's resolution limits. */
export const MIN_SIDE = 16;
export const MAX_WIDTH = 3840;
export const MAX_HEIGHT = 2160;

function roundUp(bytes: number): number {
  return Math.ceil(bytes / PAGE) * PAGE;
}

export function slotBytes(width: number, height: number): number {
  return roundUp(PIXELS + width * 4 * height);
}

export function blockBytes(width: number, height: number): number {
  return PAGE + SLOTS * slotBytes(width, height);
}

/** Why a size isn't one rox makes, or null when it is. */
export function badSize(width: number, height: number): string | null {
  const whole = Number.isInteger(width) && Number.isInteger(height);
  if (
    !whole || width < MIN_SIDE || height < MIN_SIDE || width > MAX_WIDTH || height > MAX_HEIGHT
  ) {
    return `${width}x${height} is outside 16x16 to 3840x2160`;
  }
  return null;
}

const magic = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 4));

/** Why the frame block's header isn't the one asked for, or null when it is. */
export function badFrameHeader(block: Uint8Array, width: number, height: number): string | null {
  if (block.byteLength < blockBytes(width, height)) return "the frame mapping is too short";

  const view = new DataView(block.buffer, block.byteOffset, PAGE);
  const want: [string, number, number][] = [
    ["version", 4, FRAME_VERSION],
    ["width", 8, width],
    ["height", 12, height],
    ["stride", 16, width * 4],
    ["slots", 20, SLOTS],
  ];

  if (magic(block) !== FRAME_MAGIC) return "the frame mapping's magic isn't RXF1";
  for (const [name, at, value] of want) {
    const got = view.getUint32(at, true);
    if (got !== value) return `the frame mapping's ${name} is ${got}, not ${value}`;
  }

  const slot = Number(view.getBigUint64(24, true));
  if (slot !== slotBytes(width, height)) return `the frame mapping's slot_bytes is ${slot}`;
  return null;
}

/**
 * Writes frames into the block's two slots with the counter protocol. The
 * block is `width` by `height`, the most a frame can be. A frame can be
 * smaller: its own size goes in the slot's size words and its rows are
 * packed at its own width from the slot's start.
 */
export class FrameWriter {
  readonly width: number;
  readonly height: number;
  #block: Uint8Array;
  #slotBytes: number;
  #words: BigUint64Array;
  #view: DataView;

  constructor(block: Uint8Array, width: number, height: number) {
    this.width = width;
    this.height = height;
    this.#block = block;
    this.#slotBytes = slotBytes(width, height);
    this.#view = new DataView(block.buffer, block.byteOffset, block.byteLength);

    // Every slot starts on a page, so its counter sits on an 8-byte word.
    this.#words = new BigUint64Array(block.buffer, block.byteOffset, block.byteLength / 8);
  }

  /** Where frame `n`'s slot starts in the block. */
  slotOffset(n: number): number {
    return PAGE + (n % SLOTS) * this.#slotBytes;
  }

  /**
   * Writes frame `n`, drawn at `width` by `height`, into slot `n % 2` and
   * returns the slot. `fill` gets the slot's first `width * 4 * height`
   * pixel bytes while the counter is odd, and should only copy: anything
   * slow inside it keeps the slot mid-write and rox throws away the copies
   * it starts meanwhile.
   */
  write(
    n: number,
    fill: (pixels: Uint8Array) => void,
    stampNs: () => bigint,
    width = this.width,
    height = this.height,
  ): number {
    if (width > this.width || height > this.height || width < 1 || height < 1) {
      throw new Error(`a ${width}x${height} frame doesn't fit the ${this.width}x${this.height} mapping`);
    }

    const base = this.slotOffset(n);
    const seq = base / 8;

    // Odd first, the pixels, then even. Atomics.store is the strongest
    // store JavaScript has, and keeps these in program order.
    Atomics.store(this.#words, seq, BigInt(2 * n + 1));
    this.#view.setUint32(base + 16, width, true);
    this.#view.setUint32(base + 20, height, true);
    fill(this.#block.subarray(base + PIXELS, base + PIXELS + width * 4 * height));
    this.#view.setBigUint64(base + 8, stampNs(), true);
    Atomics.store(this.#words, seq, BigInt(2 * n + 2));

    return n % SLOTS;
  }
}

/** The announce line for frame `n` in `slot`. */
export function announce(n: number, slot: number): string {
  return `f ${n} ${slot}\n`;
}

/** Why the cover block's header isn't rox's, or null when it is. */
export function badCoverHeader(block: Uint8Array): string | null {
  if (block.byteLength < PIXELS + COVER_PIXELS) return "the cover mapping is too short";

  const view = new DataView(block.buffer, block.byteOffset, PIXELS);
  if (magic(block) !== COVER_MAGIC) return "the cover mapping's magic isn't RXC1";
  if (view.getUint32(4, true) !== COVER_VERSION) return "the cover mapping isn't version 1";
  if (view.getUint32(8, true) !== COVER_SIDE || view.getUint32(12, true) !== COVER_SIDE) {
    return "the cover mapping isn't 256 by 256";
  }
  return null;
}

export type CoverRead = { is: "whole"; seq: number } | { is: "torn" } | { is: "empty" };

/** Copies the cover's pixels into `into` the way the guide says to: counter, copy, counter again. */
export function readCover(block: Uint8Array, into: Uint8Array): CoverRead {
  const view = new DataView(block.buffer, block.byteOffset, PIXELS);
  const before = view.getBigUint64(16, true);

  if (before === 0n) return { is: "empty" };
  if (before % 2n === 1n) return { is: "torn" };

  into.set(block.subarray(PIXELS, PIXELS + COVER_PIXELS));
  const after = view.getBigUint64(16, true);
  return after === before ? { is: "whole", seq: Number(before) } : { is: "torn" };
}

/** The log bin a frequency lands in, as the guide words it, unclamped. */
export function logBin(hz: number): number {
  return Math.floor(LOG_BINS * Math.log(hz / LOG_LOW_HZ) / Math.log(LOG_HIGH_HZ / LOG_LOW_HZ));
}

/** Where the two rows start, read from the header so a later layout's moves are followed. */
export interface SpectrumLayout {
  logAt: number;
  linearAt: number;
}

/**
 * Why the spectrum block isn't one this host can read, or its row offsets
 * when it is. The guide asks for the magic, a version of at least 1 and a
 * whole page, then offsets from the header rather than from its table.
 */
export function spectrumLayout(block: Uint8Array): SpectrumLayout | string {
  if (block.byteLength < SPECTRUM_BYTES) return "the spectrum mapping is too short";
  if (magic(block) !== SPECTRUM_MAGIC) return "the spectrum mapping's magic isn't RXS1";

  const view = new DataView(block.buffer, block.byteOffset, SPECTRUM_BYTES);
  if (view.getUint32(4, true) < SPECTRUM_VERSION) return "the spectrum mapping's version is 0";
  if (view.getUint32(SP.logBins, true) !== LOG_BINS || view.getUint32(SP.linearBins, true) !== LINEAR_BINS) {
    return "the spectrum mapping's rows aren't 128 and 512 bins";
  }

  // The offsets come from a block rox wrote, but a row past the page would
  // read outside the mapping, so they're held to it.
  const logAt = view.getUint32(SP.logAt, true);
  const linearAt = view.getUint32(SP.linearAt, true);
  const fits = (at: number, bins: number) => at % 4 === 0 && at + bins * 4 <= SPECTRUM_BYTES;
  if (!fits(logAt, LOG_BINS) || !fits(linearAt, LINEAR_BINS)) {
    return "the spectrum mapping's rows fall outside it";
  }

  return { logAt, linearAt };
}

export type SpectrumRead = { is: "whole"; seq: number; playing: boolean } | { is: "torn" };

/** A write takes rox tens of microseconds, so a retry or two finds a whole one. */
const SPECTRUM_TRIES = 3;

/**
 * Copies both rows into `log` and `linear` the way the guide says to:
 * counter, copy, counter again, retried while rox is mid-write. The flags
 * are read inside the same window, so the playing bit belongs to these rows.
 * A torn read can leave the rows half written: keep a copy if that matters.
 */
export function readSpectrum(
  block: Uint8Array,
  layout: SpectrumLayout,
  log: Float32Array,
  linear: Float32Array,
): SpectrumRead {
  const view = new DataView(block.buffer, block.byteOffset, SPECTRUM_BYTES);

  for (let attempt = 0; attempt < SPECTRUM_TRIES; attempt++) {
    const before = view.getBigUint64(SP.seq, true);
    if (before % 2n === 1n) continue;

    const flags = view.getUint32(SP.flags, true);
    for (let i = 0; i < LOG_BINS; i++) log[i] = view.getFloat32(layout.logAt + i * 4, true);
    for (let i = 0; i < LINEAR_BINS; i++) linear[i] = view.getFloat32(layout.linearAt + i * 4, true);

    if (view.getBigUint64(SP.seq, true) === before) {
      return { is: "whole", seq: Number(before), playing: (flags & PLAYING_FLAG) !== 0 };
    }
  }
  return { is: "torn" };
}
