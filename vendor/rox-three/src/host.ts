// The contract is rox's renderer guide, docs/03-implementation/11-renderers.md in the rox repository.

import * as THREE from "three/webgpu";

import { headlessRenderer, packRows, Readback, resizeHeadless } from "./gpu.ts";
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
import { lent, mapCover, mapFrames, mapSpectrum, monotonicNs } from "./platform/map.ts";
import { RoxState } from "./rox.ts";
import { Stage } from "./stage.ts";
import type { Manifest, Rox, Visual, VisualScene } from "./visual.ts";
import { type CoverHello, Lines, type Message, parse, type Size, type SpectrumHello } from "./wire.ts";

const RATE = 60;
const MAX_DT = 0.1;
const HELLO_WITHIN = 5000;
const LOG_EVERY = 10;

const encoder = new TextEncoder();

function log(line: string): void {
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

class Inbox {
  paused = false;
  closed = false;
  hello: Extract<Message, { type: "hello" }> | null = null;
  coverSeq: number | null | undefined = undefined;
  size: Size | null = null;
  maxFps: number | null = null;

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

  next(): Promise<void> {
    return new Promise((resolve) => this.#wake.push(resolve));
  }

  #take(message: Message): void {
    switch (message.type) {
      case "hello":
        this.hello = message;
        this.maxFps = message.maxFps;
        break;

      case "pause":
        this.paused = message.paused;
        break;

      case "maxFps":
        this.maxFps = message.fps;
        break;

      case "cover":
        this.coverSeq = message.seq;
        break;

      case "size":
        this.size = { width: message.width, height: message.height };
        break;

      default:
        this.#state.take(message);
    }
  }

  #notify(): void {
    for (const wake of this.#wake.splice(0)) wake();
  }
}

class Timing {
  frames = 0;
  render = 0;
  readback = 0;
  copy = 0;
  main = 0;
  worst = 0;
  #since = performance.now();

  due(now: number, gpu: string): string | null {
    const seconds = (now - this.#since) / 1000;
    if (seconds < LOG_EVERY) return null;

    const per = (sum: number) => (sum / Math.max(this.frames, 1)).toFixed(2);
    const line = `${this.frames} frames in ${seconds.toFixed(1)} s (${
      (this.frames / seconds).toFixed(1)
    } fps), render ${per(this.render)} ms, readback ${per(this.readback)} ms, copy ${
      per(this.copy)
    } ms, main thread ${per(this.main)} ms (worst ${this.worst.toFixed(1)}), ${memory()}, ${gpu}`;

    Object.assign(this, { frames: 0, render: 0, readback: 0, copy: 0, main: 0, worst: 0 });
    this.#since = now;
    return line;
  }

  skip(ms: number): void {
    this.#since += ms;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(ms, 0)));

const mb = (bytes: number) => (bytes / 1048576).toFixed(0);

/** rox's sandbox denies /proc/self, where Deno reads RSS, and Deno then returns 0. */
function memory(): string {
  try {
    const { rss, heapUsed } = Deno.memoryUsage();
    return rss > 0
      ? `rss ${mb(rss)} MB, heap ${mb(heapUsed)} MB`
      : `heap ${mb(heapUsed)} MB (no rss in the sandbox)`;
  } catch {
    return "memory unknown";
  }
}

export async function run<S>(visual: Visual<S>, manifest?: Manifest): Promise<never> {
  if (Deno.env.get("ROX_RENDER_API") !== "1") {
    log(`ROX_RENDER_API is ${Deno.env.get("ROX_RENDER_API") ?? "unset"}, and this host speaks 1`);
  }

  const mapWidth = envNumber("ROX_FRAMES_WIDTH");
  const mapHeight = envNumber("ROX_FRAMES_HEIGHT");
  const tooBig = badSize(mapWidth, mapHeight);
  if (tooBig !== null) fail(tooBig);

  const state = new RoxState(THREE, mapWidth, mapHeight);
  state.declare(manifest?.settings ?? []);
  const inbox = new Inbox(state);
  inbox.pump().catch((error) => fail(`stdin: ${error}`));

  const helloBy = performance.now() + HELLO_WITHIN;
  while (inbox.hello === null && !inbox.closed && performance.now() < helloBy) {
    await Promise.race([inbox.next(), sleep(helloBy - performance.now())]);
  }
  const hello = inbox.hello ?? fail("no hello from rox");

  const resizes = hello.frames !== null;
  if (resizes) {
    if (hello.frames!.width !== mapWidth || hello.frames!.height !== mapHeight) {
      fail(
        `hello's frames are ${hello.frames!.width}x${
          hello.frames!.height
        }, the environment ${mapWidth}x${mapHeight}`,
      );
    }
  } else if (hello.width !== mapWidth || hello.height !== mapHeight) {
    fail(`hello says ${hello.width}x${hello.height}, the environment ${mapWidth}x${mapHeight}`);
  }

  let width = hello.width;
  let height = hello.height;
  if (width < 1 || height < 1 || width > mapWidth || height > mapHeight) {
    fail(`hello's size ${width}x${height} doesn't fit the ${mapWidth}x${mapHeight} mapping`);
  }
  state.resize(width, height);

  state.takeSettings(hello.settings);
  state.changedSettings();

  const frames = mapFrameBlock(mapWidth, mapHeight, hello.handle);
  const writer = new FrameWriter(frames, mapWidth, mapHeight);
  const cover = hello.cover === null ? null : mapCoverBlock(hello.cover);
  const coverPixels = new Uint8Array(COVER_PIXELS);
  const spectrum = hello.spectrum === null ? null : mapSpectrumBlock(hello.spectrum);
  const spectrumRows = { log: new Float32Array(LOG_BINS), linear: new Float32Array(LINEAR_BINS), seq: -1 };
  if (spectrum !== null) state.lendSpectrum();

  const { renderer, target } = await headlessRenderer(width, height);

  const rox = state.rox as unknown as Rox<S>;
  const scene = await visual(THREE, rox);
  const stage = new Stage(THREE, renderer, scene as VisualScene);
  stage.resize(width, height);

  stage.render();
  const readback = new Readback(renderer, target);
  const timing = new Timing();
  log(
    resizes
      ? `started at ${width}x${height}, resizes up to ${mapWidth}x${mapHeight}`
      : `started at ${width}x${height}`,
  );

  // rox takes a frame at the size it told last or the one before: a frame drawn just before a size line is whole.
  let told: Size[] = [{ width, height }];
  const takes = (w: number, h: number) => told.some((size) => size.width === w && size.height === h);

  const deliver = async (ready: number): Promise<number> => {
    let waited = 0;
    const asked = performance.now();

    await readback.take(ready, (read) => {
      const mapped = performance.now();
      waited = mapped - asked;

      if (!takes(read.width, read.height)) return;

      const slot = writer.write(
        ready,
        (pixels) => {
          packRows(read.rows, read.bytesPerRow, pixels, read.width, read.height);
        },
        monotonicNs,
        read.width,
        read.height,
      );
      Deno.stdout.writeSync(encoder.encode(announce(ready, slot)));
      timing.copy += performance.now() - mapped;
    });
    return waited;
  };

  const resize = async (size: Size): Promise<number | null> => {
    const w = Math.min(size.width, mapWidth);
    const h = Math.min(size.height, mapHeight);
    if (w < 1 || h < 1 || (w === width && h === height)) {
      told = [{ width: w, height: h }, ...told].slice(0, 2);
      return null;
    }

    const began = performance.now();
    told = [{ width: w, height: h }, { width, height }];

    for (const frame of readback.pendingFrames()) await deliver(frame);

    resizeHeadless(renderer, target, w, h);
    readback.reserve(w, h);
    width = w;
    height = h;
    state.resize(w, h);
    stage.resize(w, h);
    scene.resize?.(rox);
    return performance.now() - began;
  };

  let n = 0;
  let last = performance.now();
  let due = last;
  let resized: { size: string; ms: number } | null = null;

  while (!inbox.closed) {
    if (inbox.paused) {
      // rox reads no stdout while paused, and a renderer that keeps announcing blocks on the full pipe.
      const pausedAt = performance.now();
      await readback.drain();
      while (inbox.paused && !inbox.closed) await inbox.next();

      timing.skip(performance.now() - pausedAt);
      last = performance.now();
      due = last;
      continue;
    }

    if (inbox.size !== null) {
      const size = inbox.size;
      inbox.size = null;
      if (resizes) {
        const ms = await resize(size);
        if (ms !== null) resized = { size: `${width}x${height}`, ms };
      } else {
        log(
          `rox sent a size line, ${size.width}x${size.height}, to a session that doesn't resize: drawing on at ${width}x${height}`,
        );
      }
    }

    const changed = state.changedSettings();
    if (changed.length > 0) scene.settings?.(rox, changed as (keyof S & string)[]);

    const start = performance.now();
    const dt = Math.min((start - last) / 1000, MAX_DT);
    last = start;

    if (inbox.coverSeq !== undefined) {
      if (inbox.coverSeq === null || cover === null) {
        state.cover(null);
        inbox.coverSeq = undefined;
      } else if (readCover(cover, coverPixels).is === "whole") {
        state.cover(coverPixels);
        inbox.coverSeq = undefined;
      }
    }

    if (spectrum !== null) {
      const read = readSpectrum(spectrum.block, spectrum.layout, spectrumRows.log, spectrumRows.linear);
      if (read.is === "whole" && read.seq !== spectrumRows.seq) {
        spectrumRows.seq = read.seq;
        state.spectrum(spectrumRows.log, spectrumRows.linear, read.playing);
      }
    }

    state.step(dt);
    stage.update(state.rox, dt);
    stage.render();
    readback.submit(n);
    const drawn = performance.now();

    if (resized !== null) {
      log(
        `drawing at ${resized.size}: ${resized.ms.toFixed(1)} ms to resize, ${
          (drawn - start).toFixed(1)
        } ms for the first frame`,
      );
      resized = null;
    }

    const ready = n - 2;
    let waited = 0;
    if (ready >= 0 && readback.pending(ready)) waited = await deliver(ready);
    const copied = performance.now();

    timing.frames += 1;
    timing.render += drawn - start;
    timing.readback += waited;
    const main = copied - start - waited;
    timing.main += main;
    timing.worst = Math.max(timing.worst, main);

    const gpu = `textures ${renderer.info.memory.textures}, readback ${mb(readback.bytes)} MB`;
    const line = timing.due(performance.now(), gpu);
    if (line !== null) log(line);

    n += 1;
    const rate = Math.min(RATE, inbox.maxFps ?? RATE);
    due = Math.max(due + 1000 / rate, performance.now());
    await sleep(due - performance.now());
  }

  Deno.exit(0);
}

function mapFrameBlock(width: number, height: number, handle: number): Uint8Array {
  const at = lent(Deno.env.get("ROX_FRAMES_FD"), handle) ??
    fail("rox lent no frames: no ROX_FRAMES_FD, or on Windows no handle in hello");

  const block = mapFrames(at, blockBytes(width, height));
  const bad = badFrameHeader(block, width, height);
  if (bad !== null) fail(bad);
  return block;
}

function mapCoverBlock(hello: CoverHello): Uint8Array | null {
  const at = lent(Deno.env.get("ROX_COVER_FD") ?? hello.fd, hello.handle);
  if (at === null) {
    log("hello lends a cover with no fd or handle, so this run has none");
    return null;
  }

  const block = mapCover(at, COVER_BYTES);
  const bad = badCoverHeader(block);
  if (bad !== null) {
    log(`${bad}, so this run has no cover`);
    return null;
  }
  return block;
}

function mapSpectrumBlock(hello: SpectrumHello): { block: Uint8Array; layout: SpectrumLayout } | null {
  const at = lent(Deno.env.get("ROX_SPECTRUM_FD") ?? hello.fd, hello.handle);
  if (at === null) {
    log("hello lends a spectrum with no fd or handle, so this run reads the pool instead");
    return null;
  }

  const block = mapSpectrum(at, SPECTRUM_BYTES);
  const layout = spectrumLayout(block);
  if (typeof layout === "string") {
    log(`${layout}, so this run reads the pool instead`);
    return null;
  }
  return { block, layout };
}
