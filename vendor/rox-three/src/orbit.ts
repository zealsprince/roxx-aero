import type * as THREE from "three/webgpu";

import type { Pointer, PointerButton } from "./pointer.ts";

export interface OrbitOptions {
  target?: readonly [number, number, number];
  /** The most it turns either way round the vertical, in radians. 0.6 when left out. */
  yaw?: number;
  pitch?: number;
  zoom?: readonly [number, number];
  buttons?: readonly PointerButton[];
  speed?: number;
  /** Seconds it takes to ease back once the drag lets go, or null to hold where it was left. 1.5 when left out. */
  settle?: number | null;
  scroll?: boolean;
}

/** On the camera, since the browser preview bundles each visual with its own copy of this module. */
const KEY = "roxOrbit";

export function orbitOf(camera: THREE.Camera): Orbit | undefined {
  const found = camera.userData[KEY];
  return found !== undefined && typeof found.apply === "function" ? found as Orbit : undefined;
}

const FOLLOW = 0.08;
const LINGER = 0.3;
const ZOOM_STEP = 0.08;

const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high);

export class Orbit {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  enabled = true;

  readonly camera: THREE.Camera;
  readonly options: Required<Omit<OrbitOptions, "target">>;
  #target: readonly [number, number, number];

  #toYaw = 0;
  #toPitch = 0;
  #toZoom = 1;
  #idle = Infinity;
  #busy = false;

  #saved: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null;
  #applied = false;
  #scratch:
    | { offset: THREE.Vector3; axis: THREE.Vector3; turn: THREE.Quaternion; tip: THREE.Quaternion }
    | null = null;

  constructor(camera: THREE.Camera, options: OrbitOptions = {}) {
    this.camera = camera;
    this.#target = options.target ?? [0, 0, 0];
    this.options = {
      yaw: options.yaw ?? 0.6,
      pitch: options.pitch ?? 0.3,
      zoom: options.zoom ?? [0.75, 1.3],
      buttons: options.buttons ?? ["middle", "right"],
      speed: options.speed ?? 2.5,
      settle: options.settle === undefined ? 1.5 : options.settle,
      scroll: options.scroll ?? true,
    };
    camera.userData[KEY] = this;
  }

  get busy(): boolean {
    return this.#busy;
  }

  reset(): void {
    this.#toYaw = 0;
    this.#toPitch = 0;
    this.#toZoom = 1;
  }

  update(
    rox: { readonly pointer: Pointer; readonly width: number; readonly height: number },
    dt: number,
  ): void {
    const { pointer } = rox;
    const o = this.options;
    const aspect = rox.width / Math.max(rox.height, 1);

    const held = this.enabled ? o.buttons.find((button) => pointer.dragging(button)) : undefined;
    this.#busy = held !== undefined;

    if (held !== undefined) {
      this.#toYaw = clamp(this.#toYaw + pointer.moved.x * aspect * o.speed, -o.yaw, o.yaw);
      this.#toPitch = clamp(this.#toPitch + pointer.moved.y * o.speed, -o.pitch, o.pitch);
      this.#idle = 0;
    } else {
      this.#idle += dt;
    }

    if (this.enabled && o.buttons.some((button) => pointer.clicked(button))) this.reset();

    if (this.enabled && o.scroll && pointer.scroll.y !== 0) {
      const lines = clamp(pointer.scroll.y, -4, 4);
      this.#toZoom = clamp(this.#toZoom * (1 - ZOOM_STEP) ** lines, o.zoom[0], o.zoom[1]);
    }

    if (o.settle !== null && this.#idle > LINGER) {
      const back = Math.exp(-dt / Math.max(o.settle / 3, 1e-3));
      this.#toYaw *= back;
      this.#toPitch *= back;
    }

    const follow = 1 - Math.exp(-dt / FOLLOW);
    this.yaw += (this.#toYaw - this.yaw) * follow;
    this.pitch += (this.#toPitch - this.pitch) * follow;
    this.zoom += (this.#toZoom - this.zoom) * follow;
  }

  apply(): void {
    if (this.#applied) return;
    this.#applied = true;

    const camera = this.camera;
    const scratch = this.#scratch ??= {
      offset: camera.position.clone(),
      axis: camera.position.clone(),
      turn: camera.quaternion.clone(),
      tip: camera.quaternion.clone(),
    };
    const saved = this.#saved ??= {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
    };
    saved.position.copy(camera.position);
    saved.quaternion.copy(camera.quaternion);

    if (this.yaw === 0 && this.pitch === 0 && this.zoom === 1) return;

    const [tx, ty, tz] = this.#target;
    scratch.turn.setFromAxisAngle(scratch.axis.set(0, 1, 0), -this.yaw);
    scratch.axis.set(1, 0, 0).applyQuaternion(camera.quaternion).applyQuaternion(scratch.turn).normalize();
    scratch.tip.setFromAxisAngle(scratch.axis, -this.pitch);
    scratch.tip.multiply(scratch.turn);

    scratch.offset.set(camera.position.x - tx, camera.position.y - ty, camera.position.z - tz);
    scratch.offset.applyQuaternion(scratch.tip).multiplyScalar(this.zoom);
    camera.position.set(tx + scratch.offset.x, ty + scratch.offset.y, tz + scratch.offset.z);
    camera.quaternion.premultiply(scratch.tip);
  }

  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;

    if (this.#saved === null) return;
    this.camera.position.copy(this.#saved.position);
    this.camera.quaternion.copy(this.#saved.quaternion);
  }
}
