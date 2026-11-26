// three's WebGPU renderer under Deno, with no browser, and the pipelined
// readback that gets each frame back to the CPU.

import * as THREE from "three/webgpu";

/** Frames in flight between the draw and the copy out. Three is two frames of latency. */
const DEPTH = 3;
/** A buffer-to-texture copy starts each row on a multiple of this. */
const ROW_ALIGN = 256;

/**
 * A renderer drawing into an offscreen render target of `width` by
 * `height`. Deno has WebGPU and OffscreenCanvas but no DOM, so two things
 * three expects are stood in: `canvas.style`, which setSize writes, and
 * requestAnimationFrame, which three's own animation loop calls.
 */
export async function headlessRenderer(width: number, height: number): Promise<{
  renderer: THREE.WebGPURenderer;
  target: THREE.RenderTarget;
}> {
  const global = globalThis as unknown as Record<string, unknown>;
  global.requestAnimationFrame ??= (callback: (now: number) => void) =>
    setTimeout(() => callback(performance.now()), 16);
  global.cancelAnimationFrame ??= (id: number) => clearTimeout(id);

  const canvas = new OffscreenCanvas(width, height) as OffscreenCanvas & { style: object };
  canvas.style = {};

  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
  await renderer.init();
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    throw new Error("three fell back from WebGPU, and this host reads frames back through WebGPU");
  }
  renderer.setSize(width, height, false);

  // The pipeline encodes sRGB in its shader, so the target is plain RGBA8:
  // an sRGB format would encode it a second time.
  const target = new THREE.RenderTarget(width, height, {
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
    depthBuffer: false,
  });
  renderer.setRenderTarget(target);

  return { renderer, target };
}

/**
 * A new size for everything the headless renderer draws into. three sizes
 * the scene's pass and the bloom from the renderer on their next frame, and
 * the target frees its old texture here and makes the new one when it's
 * next drawn.
 */
export function resizeHeadless(
  renderer: THREE.WebGPURenderer,
  target: THREE.RenderTarget,
  width: number,
  height: number,
): void {
  renderer.setSize(width, height, false);
  target.setSize(width, height);
}

interface InFlight {
  frame: number;
  width: number;
  height: number;
  bytesPerRow: number;
  mapped: Promise<void>;
}

/** A frame read back, its rows padded to `bytesPerRow`. */
export interface ReadFrame {
  rows: Uint8Array;
  width: number;
  height: number;
  bytesPerRow: number;
}

/** The bytes a row of `width` takes in a buffer a texture is copied into. */
export const rowBytes = (width: number) => Math.ceil((width * 4) / ROW_ALIGN) * ROW_ALIGN;

/**
 * Copies each drawn frame into one of three persistent buffers the CPU can
 * map, and hands back the one from two frames earlier, so the CPU never
 * waits on the frame it just drew. Each frame is copied at the render
 * target's size when it was drawn, so a resize between two frames needs
 * nothing from the frames already in flight.
 */
/** The part of three's WebGPU backend the readback reaches into. */
interface Backend {
  device: GPUDevice;
  get(object: unknown): { texture?: GPUTexture };
}

export class Readback {
  #backend: Backend;
  #device: GPUDevice;
  #target: THREE.RenderTarget;
  #buffers: GPUBuffer[] = [];
  /** Bytes each buffer holds. It only grows, so the buffers stay put while sizes come and go below it. */
  #capacity = 0;
  #inFlight: (InFlight | null)[] = Array.from({ length: DEPTH }, () => null);
  #gc: ((options: { type: string }) => void) | undefined;

  constructor(renderer: THREE.WebGPURenderer, target: THREE.RenderTarget) {
    // Neither the device nor the target's GPU texture is public in three.
    // backend.get() is the backend's own map from three's objects to
    // WebGPU's, and both are there once the target has been drawn into.
    this.#backend = renderer.backend as unknown as Backend;
    this.#device = this.#backend.device;
    this.#target = target;
    this.#grow(rowBytes(target.width) * target.height);

    // Deno's getMappedRange hands back a fresh copy each time, 8 MB a frame
    // at 1080p, and V8 leaves those to pile up past a gigabyte before it
    // collects them. A minor collection after each frame, about 0.15 ms,
    // keeps the process flat. It's there with --v8-flags=--expose-gc.
    this.#gc = (globalThis as { gc?: (options: { type: string }) => void }).gc;
  }

  /** Bytes of GPU buffer this holds, for the timing line. */
  get bytes(): number {
    return this.#capacity * DEPTH;
  }

  /** Whether any frame was submitted and not yet taken. */
  get busy(): boolean {
    return this.#inFlight.some((flight) => flight !== null);
  }

  /**
   * Makes room for frames of `width` by `height`. Growing replaces the
   * buffers, so every frame in flight has to have been taken first.
   */
  reserve(width: number, height: number): void {
    const needed = rowBytes(width) * height;
    if (needed <= this.#capacity) return;
    if (this.busy) throw new Error("the readback buffers can't grow with frames in flight");
    this.#grow(needed);
  }

  #grow(bytes: number): void {
    // destroy() frees the GPU memory now rather than whenever the wrapper
    // is collected.
    for (const buffer of this.#buffers) buffer.destroy();

    // MAP_READ and COPY_DST alone, which lands in memory the CPU caches.
    // Adding MAP_WRITE would move it to memory read uncached across the bus.
    this.#buffers = Array.from(
      { length: DEPTH },
      () =>
        this.#device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
    );
    this.#capacity = bytes;
  }

  /** Queues the copy of frame `frame`, just drawn, and starts mapping it. */
  submit(frame: number): void {
    const at = frame % DEPTH;
    if (this.#inFlight[at] !== null) throw new Error(`frame ${frame} would overwrite one in flight`);

    // The target's texture is made again after each resize, so it's looked
    // up for every frame.
    const texture = this.#backend.get(this.#target.texture).texture;
    if (texture === undefined) throw new Error("the render target has no GPU texture yet");

    const { width, height } = this.#target;
    const bytesPerRow = rowBytes(width);
    const bytes = bytesPerRow * height;
    if (bytes > this.#capacity) throw new Error(`a ${width}x${height} frame needs reserve() first`);

    const encoder = this.#device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture },
      { buffer: this.#buffers[at], bytesPerRow },
      [width, height],
    );
    this.#device.queue.submit([encoder.finish()]);

    const mapped = this.#buffers[at].mapAsync(GPUMapMode.READ, 0, bytes);
    this.#inFlight[at] = { frame, width, height, bytesPerRow, mapped };
  }

  /** Whether frame `frame` was submitted and not yet taken. */
  pending(frame: number): boolean {
    return this.#inFlight[frame % DEPTH]?.frame === frame;
  }

  /** The frames in flight, oldest first. */
  pendingFrames(): number[] {
    return this.#inFlight.filter((f) => f !== null).map((f) => f!.frame).sort((a, b) => a - b);
  }

  /** Waits for frame `frame`'s map, then hands it to `copy`. */
  async take(frame: number, copy: (read: ReadFrame) => void): Promise<void> {
    const at = frame % DEPTH;
    const flight = this.#inFlight[at];
    if (flight?.frame !== frame) throw new Error(`frame ${frame} isn't in flight`);

    await flight.mapped;
    const buffer = this.#buffers[at];
    try {
      const rows = new Uint8Array(buffer.getMappedRange(0, flight.bytesPerRow * flight.height));
      copy({ rows, width: flight.width, height: flight.height, bytesPerRow: flight.bytesPerRow });
    } finally {
      buffer.unmap();
      this.#inFlight[at] = null;
      this.#gc?.({ type: "minor" });
    }
  }

  /** Waits out every frame in flight and throws them away, as on a pause. */
  async drain(): Promise<void> {
    for (const frame of this.pendingFrames()) await this.take(frame, () => {});
  }
}

/** Copies padded rows from the GPU into packed rows, `width * 4` bytes each. */
export function packRows(
  rows: Uint8Array,
  bytesPerRow: number,
  into: Uint8Array,
  width: number,
  height: number,
): void {
  const packed = width * 4;
  if (bytesPerRow === packed) {
    into.set(rows.subarray(0, packed * height));
    return;
  }

  for (let y = 0; y < height; y++) {
    into.set(rows.subarray(y * bytesPerRow, y * bytesPerRow + packed), y * packed);
  }
}
