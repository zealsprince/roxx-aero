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

interface InFlight {
  frame: number;
  mapped: Promise<void>;
}

/**
 * Copies each drawn frame into one of three persistent buffers the CPU can
 * map, and hands back the one from two frames earlier, so the CPU never
 * waits on the frame it just drew.
 */
export class Readback {
  readonly bytesPerRow: number;
  #device: GPUDevice;
  #texture: GPUTexture;
  #width: number;
  #height: number;
  #buffers: GPUBuffer[];
  #inFlight: (InFlight | null)[];
  #gc: ((options: { type: string }) => void) | undefined;

  constructor(renderer: THREE.WebGPURenderer, target: THREE.RenderTarget) {
    // Neither the device nor the target's GPU texture is public in three.
    // backend.get() is the backend's own map from three's objects to
    // WebGPU's, and both are there once the target has been drawn into.
    const backend = renderer.backend as unknown as {
      device: GPUDevice;
      get(object: unknown): { texture?: GPUTexture };
    };
    const texture = backend.get(target.texture).texture;
    if (texture === undefined) throw new Error("the render target has no GPU texture yet");

    this.#device = backend.device;
    this.#texture = texture;
    this.#width = target.width;
    this.#height = target.height;
    this.bytesPerRow = Math.ceil((target.width * 4) / ROW_ALIGN) * ROW_ALIGN;

    // MAP_READ and COPY_DST alone, which lands in memory the CPU caches.
    // Adding MAP_WRITE would move it to memory read uncached across the bus.
    this.#buffers = Array.from({ length: DEPTH }, () =>
      this.#device.createBuffer({
        size: this.bytesPerRow * target.height,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      }));
    this.#inFlight = this.#buffers.map(() => null);

    // Deno's getMappedRange hands back a fresh copy each time, 8 MB a frame
    // at 1080p, and V8 leaves those to pile up past a gigabyte before it
    // collects them. A minor collection after each frame, about 0.15 ms,
    // keeps the process flat. It's there with --v8-flags=--expose-gc.
    this.#gc = (globalThis as { gc?: (options: { type: string }) => void }).gc;
  }

  /** Queues the copy of frame `frame`, just drawn, and starts mapping it. */
  submit(frame: number): void {
    const at = frame % DEPTH;
    if (this.#inFlight[at] !== null) throw new Error(`frame ${frame} would overwrite one in flight`);

    const encoder = this.#device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture: this.#texture },
      { buffer: this.#buffers[at], bytesPerRow: this.bytesPerRow },
      [this.#width, this.#height],
    );
    this.#device.queue.submit([encoder.finish()]);

    this.#inFlight[at] = { frame, mapped: this.#buffers[at].mapAsync(GPUMapMode.READ) };
  }

  /** Whether frame `frame` was submitted and not yet taken. */
  pending(frame: number): boolean {
    return this.#inFlight[frame % DEPTH]?.frame === frame;
  }

  /** Waits for frame `frame`'s map, then hands its rows to `copy`, packed or padded as `bytesPerRow` says. */
  async take(frame: number, copy: (rows: Uint8Array) => void): Promise<void> {
    const at = frame % DEPTH;
    const flight = this.#inFlight[at];
    if (flight?.frame !== frame) throw new Error(`frame ${frame} isn't in flight`);

    await flight.mapped;
    const buffer = this.#buffers[at];
    try {
      copy(new Uint8Array(buffer.getMappedRange()));
    } finally {
      buffer.unmap();
      this.#inFlight[at] = null;
      this.#gc?.({ type: "minor" });
    }
  }

  /** Waits out every frame in flight and throws them away, as on a pause. */
  async drain(): Promise<void> {
    for (const flight of this.#inFlight) {
      if (flight !== null) await this.take(flight.frame, () => {});
    }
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
