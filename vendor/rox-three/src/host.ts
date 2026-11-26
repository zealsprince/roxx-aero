// The host rox runs for a render target: it reads rox's lines, maps rox's
// shared memory, draws the visual with three, reads each frame back and
// writes it into a slot. The contract is rox's renderer guide,
// docs/03-implementation/11-renderers.md in the rox repository.

import * as THREE from "three/webgpu";

import { headlessRenderer, packRows, Readback } from "./gpu.ts";
import {
  announce,
  badCoverHeader,
  badFrameHeader,
  badSize,
  blockBytes,
  COVER_BYTES,
  COVER_PIXELS,
  FrameWriter,
  LINEAR_BINS,
  LOG_BINS,
  readCover,
  readSpectrum,
  SPECTRUM_BYTES,
  type SpectrumLayout,
  spectrumLayout,
} from "./layout.ts";
import { mapCover, mapFrames, mapSpectrum, monotonicNs } from "./platform/map.ts";
import { RoxState } from "./rox.ts";
import { Stage } from "./stage.ts";
import type { Visual } from "./visual.ts";
import { type CoverHello, Lines, type Message, parse, type SpectrumHello } from "./wire.ts";

/** Frames a second, on this host's own clock. rox doesn't say the display's rate. */
const RATE = 60;
/** The longest step a visual is handed, so a stall doesn't fling everything forward. */
const MAX_DT = 0.1;
/** How long to wait for hello, the first line rox writes. */
const HELLO_WITHIN = 5000;
/** How often a timing line goes to rox's log, in seconds. */
const LOG_EVERY = 10;

const encoder = new TextEncoder();

function log(line: string): void {
  // stderr goes to rox's log a line at a time.
  Deno.stderr.writeSync(encoder.encode(`rox-three: ${line}\n`));
}

function fail(why: string): never {
  log(why);
  Deno.exit(1);
}

function envNumber(name: string): number {
  const value = Number(Deno.env.get(name));
  if (!Number.isInteger(value)) fail(`${name} isn't set to a number`);
  return value;
}

/** stdin, read on its own so a frame never waits on a line. */
class Inbox {
  paused = false;
  closed = false;
  hello: Extract<Message, { type: "hello" }> | null = null;
  /** The newest cover line's counter, until the host reads it. */
  coverSeq: number | null | undefined = undefined;

  #state: RoxState;
  #wake: (() => void)[] = [];

  constructor(state: RoxState) {
    this.#state = state;
  }

  async pump(): Promise<void> {
    const lines = new Lines();

    for await (const chunk of Deno.stdin.readable) {
      for (const line of lines.push(chunk)) this.#take(parse(line));
      this.#notify();
    }

    this.closed = true;
    this.#notify();
  }

  /** Resolves on the next line or the close. */
  next(): Promise<void> {
    return new Promise((resolve) => this.#wake.push(resolve));
  }

  #take(message: Message): void {
    switch (message.type) {
      case "hello":
        this.hello = message;
        break;

      case "pause":
        this.paused = message.paused;
        break;

      case "cover":
        this.coverSeq = message.seq;
        break;

      default:
        this.#state.take(message);
    }
  }

  #notify(): void {
    for (const wake of this.#wake.splice(0)) wake();
  }
}

/** Running sums for the timing line. */
class Timing {
  frames = 0;
  render = 0;
  readback = 0;
  copy = 0;
  main = 0;
  worst = 0;
  #since = performance.now();

  /** The line for the last span, if one is due, and a fresh span after it. */
  due(now: number): string | null {
    const seconds = (now - this.#since) / 1000;
    if (seconds < LOG_EVERY) return null;

    const per = (sum: number) => (sum / Math.max(this.frames, 1)).toFixed(2);
    const rss = (Deno.memoryUsage().rss / 1048576).toFixed(0);
    const line = `${this.frames} frames in ${seconds.toFixed(1)} s (${
      (this.frames / seconds).toFixed(1)
    } fps), render ${per(this.render)} ms, readback ${per(this.readback)} ms, copy ${
      per(this.copy)
    } ms, main thread ${per(this.main)} ms (worst ${this.worst.toFixed(1)}), rss ${rss} MB`;

    Object.assign(this, { frames: 0, render: 0, readback: 0, copy: 0, main: 0, worst: 0 });
    this.#since = now;
    return line;
  }

  /** Leaves a pause out of the span, so its frame rate is the drawing's. */
  skip(ms: number): void {
    this.#since += ms;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(ms, 0)));

/** Runs `visual` for rox until stdin closes. */
export async function run(visual: Visual): Promise<never> {
  if (Deno.env.get("ROX_RENDER_API") !== "1") {
    log(`ROX_RENDER_API is ${Deno.env.get("ROX_RENDER_API") ?? "unset"}, and this host speaks 1`);
  }

  const width = envNumber("ROX_FRAMES_WIDTH");
  const height = envNumber("ROX_FRAMES_HEIGHT");
  const tooBig = badSize(width, height);
  if (tooBig !== null) fail(tooBig);

  const state = new RoxState(THREE, width, height);
  const inbox = new Inbox(state);
  inbox.pump().catch((error) => fail(`stdin: ${error}`));

  // hello is always first.
  const helloBy = performance.now() + HELLO_WITHIN;
  while (inbox.hello === null && !inbox.closed && performance.now() < helloBy) {
    await Promise.race([inbox.next(), sleep(helloBy - performance.now())]);
  }
  const hello = inbox.hello ?? fail("no hello from rox");
  if (hello.width !== width || hello.height !== height) {
    fail(`hello says ${hello.width}x${hello.height}, the environment ${width}x${height}`);
  }

  const frames = mapFrameBlock(width, height);
  const writer = new FrameWriter(frames, width, height);
  const cover = hello.cover === null ? null : mapCoverBlock(hello.cover);
  const coverPixels = new Uint8Array(COVER_PIXELS);
  const spectrum = hello.spectrum === null ? null : mapSpectrumBlock(hello.spectrum);
  const spectrumRows = { log: new Float32Array(LOG_BINS), linear: new Float32Array(LINEAR_BINS), seq: -1 };
  if (spectrum !== null) state.lendSpectrum();

  const { renderer, target } = await headlessRenderer(width, height);
  const scene = await visual(THREE, state.rox);
  const stage = new Stage(THREE, renderer, scene);
  stage.resize(width, height);

  // The target's GPU texture exists once something has been drawn into it.
  stage.render();
  const readback = new Readback(renderer, target);
  const timing = new Timing();
  log(`started at ${width}x${height}`);

  let n = 0;
  let last = performance.now();
  let due = last;

  while (!inbox.closed) {
    if (inbox.paused) {
      // Nothing is drawn or announced while paused: rox reads no stdout
      // then, and a renderer that keeps announcing blocks on the full pipe.
      const pausedAt = performance.now();
      await readback.drain();
      while (inbox.paused && !inbox.closed) await inbox.next();

      timing.skip(performance.now() - pausedAt);
      last = performance.now();
      due = last;
      continue;
    }

    const start = performance.now();
    const dt = Math.min((start - last) / 1000, MAX_DT);
    last = start;

    // A cover counter rox has finished writing. A torn read waits for the
    // next frame: rox is writing it again, and its line is on its way.
    if (inbox.coverSeq !== undefined) {
      if (inbox.coverSeq === null || cover === null) {
        state.cover(null);
        inbox.coverSeq = undefined;
      } else if (readCover(cover, coverPixels).is === "whole") {
        state.cover(coverPixels);
        inbox.coverSeq = undefined;
      }
    }

    // The spectrum has no line on the wire: it's read whenever a frame is
    // drawn. A torn read keeps the rows from the read before.
    if (spectrum !== null) {
      const read = readSpectrum(spectrum.block, spectrum.layout, spectrumRows.log, spectrumRows.linear);
      if (read.is === "whole" && read.seq !== spectrumRows.seq) {
        spectrumRows.seq = read.seq;
        state.spectrum(spectrumRows.log, spectrumRows.linear, read.playing);
      }
    }

    state.step(dt);
    scene.update?.(dt);
    stage.render();
    readback.submit(n);
    const drawn = performance.now();

    // The frame from two frames ago is mapped by now, or nearly.
    const ready = n - 2;
    let copied = drawn;
    let waited = 0;
    if (ready >= 0 && readback.pending(ready)) {
      await readback.take(ready, (rows) => {
        const mapped = performance.now();
        waited = mapped - drawn;

        const slot = writer.write(ready, (pixels) => {
          packRows(rows, readback.bytesPerRow, pixels, width, height);
        }, monotonicNs);
        Deno.stdout.writeSync(encoder.encode(announce(ready, slot)));
        copied = performance.now();
        timing.copy += copied - mapped;
      });
    }

    timing.frames += 1;
    timing.render += drawn - start;
    timing.readback += waited;
    const main = (drawn - start) + (copied - drawn - waited);
    timing.main += main;
    timing.worst = Math.max(timing.worst, main);

    const line = timing.due(performance.now());
    if (line !== null) log(line);

    // Paced on this host's clock. Behind, it doesn't race to catch up.
    n += 1;
    due = Math.max(due + 1000 / RATE, performance.now());
    await sleep(due - performance.now());
  }

  // stdin closed: rox wants this process gone.
  Deno.exit(0);
}

function mapFrameBlock(width: number, height: number): Uint8Array {
  const fd = Number(Deno.env.get("ROX_FRAMES_FD"));
  if (!Number.isInteger(fd)) {
    fail(
      "no ROX_FRAMES_FD: on Windows rox lends a section handle, which needs MapViewOfFile, and this host can't map one yet",
    );
  }

  const block = mapFrames(fd, blockBytes(width, height));
  const bad = badFrameHeader(block, width, height);
  if (bad !== null) fail(bad);
  return block;
}

function mapCoverBlock(hello: CoverHello): Uint8Array | null {
  const fd = Number(Deno.env.get("ROX_COVER_FD") ?? hello.fd);
  if (!Number.isInteger(fd)) {
    log("hello lends a cover with no fd, so this run has none");
    return null;
  }

  const block = mapCover(fd, COVER_BYTES);
  const bad = badCoverHeader(block);
  if (bad !== null) {
    log(`${bad}, so this run has no cover`);
    return null;
  }
  return block;
}

function mapSpectrumBlock(hello: SpectrumHello): { block: Uint8Array; layout: SpectrumLayout } | null {
  const fd = Number(Deno.env.get("ROX_SPECTRUM_FD") ?? hello.fd);
  if (!Number.isInteger(fd)) {
    log("hello lends a spectrum with no fd, so this run reads the pool instead");
    return null;
  }

  const block = mapSpectrum(fd, SPECTRUM_BYTES);
  const layout = spectrumLayout(block);
  if (typeof layout === "string") {
    log(`${layout}, so this run reads the pool instead`);
    return null;
  }
  return { block, layout };
}
