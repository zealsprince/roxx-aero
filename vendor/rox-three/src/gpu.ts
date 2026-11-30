import * as THREE from "three/webgpu";

const DEPTH = 3;
const ROW_ALIGN = 256;

/** Deno has WebGPU and OffscreenCanvas but no DOM: `canvas.style` and requestAnimationFrame are stood in. */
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

  // The pipeline encodes sRGB in its shader, so an sRGB target would encode it twice.
  const target = new THREE.RenderTarget(width, height, {
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
    depthBuffer: false,
  });
  renderer.setRenderTarget(target);

  return { renderer, target };
}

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

export interface ReadFrame {
  rows: Uint8Array;
  width: number;
  height: number;
  bytesPerRow: number;
}

export const rowBytes = (width: number) => Math.ceil((width * 4) / ROW_ALIGN) * ROW_ALIGN;

interface Backend {
  device: GPUDevice;
  get(object: unknown): { texture?: GPUTexture };
}

export class Readback {
  #backend: Backend;
  #device: GPUDevice;
  #target: THREE.RenderTarget;
  #buffers: GPUBuffer[] = [];
  #capacity = 0;
  #inFlight: (InFlight | null)[] = Array.from({ length: DEPTH }, () => null);
  #gc: ((options: { type: string }) => void) | undefined;

  constructor(renderer: THREE.WebGPURenderer, target: THREE.RenderTarget) {
    // three doesn't expose the device or the target's GPU texture. backend.get() has both once the target is drawn.
    this.#backend = renderer.backend as unknown as Backend;
    this.#device = this.#backend.device;
    this.#target = target;
    this.#grow(rowBytes(target.width) * target.height);

    // Deno's getMappedRange returns a fresh copy a frame (8 MB at 1080p) that V8 lets pile past a gigabyte. A minor GC a frame, about 0.15 ms, keeps it flat.
    this.#gc = (globalThis as { gc?: (options: { type: string }) => void }).gc;
  }

  get bytes(): number {
    return this.#capacity * DEPTH;
  }

  get busy(): boolean {
    return this.#inFlight.some((flight) => flight !== null);
  }

  reserve(width: number, height: number): void {
    const needed = rowBytes(width) * height;
    if (needed <= this.#capacity) return;
    if (this.busy) throw new Error("the readback buffers can't grow with frames in flight");
    this.#grow(needed);
  }

  #grow(bytes: number): void {
    for (const buffer of this.#buffers) buffer.destroy();

    // MAP_READ and COPY_DST alone gets memory the CPU caches. MAP_WRITE would make it uncached.
    this.#buffers = Array.from(
      { length: DEPTH },
      () =>
        this.#device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
    );
    this.#capacity = bytes;
  }

  submit(frame: number): void {
    const at = frame % DEPTH;
    if (this.#inFlight[at] !== null) throw new Error(`frame ${frame} would overwrite one in flight`);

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

  pending(frame: number): boolean {
    return this.#inFlight[frame % DEPTH]?.frame === frame;
  }

  pendingFrames(): number[] {
    return this.#inFlight.filter((f) => f !== null).map((f) => f!.frame).sort((a, b) => a - b);
  }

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

  async drain(): Promise<void> {
    for (const frame of this.pendingFrames()) await this.take(frame, () => {});
  }
}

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
