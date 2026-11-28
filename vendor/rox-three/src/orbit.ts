// An orbit a visual can opt into: a middle or right drag turns its camera
// round a target, scroll moves it in and out, and once the drag lets go the
// view eases back to the visual's own. It's an offset on whatever the
// visual does with its camera: the host turns the camera after the visual's
// update, draws, and puts it back, so a visual that moves its camera every
// frame and one that never does both keep their own motion under it.
//
// rox never sends the pointer to a backdrop, and a Renderer panel keeps the
// right button for its menu, so an orbit is something the user may find,
// never something a visual leans on. It imports nothing from three: it works
// on the camera's own vectors.

import type * as THREE from "three/webgpu";

import type { Pointer, PointerButton } from "./pointer.ts";

export interface OrbitOptions {
  /** The point it turns round, in world space. The origin when left out. */
  target?: readonly [number, number, number];
  /** The most it turns either way round the vertical, in radians. 0.6 when left out. */
  yaw?: number;
  /** The most it tips up or down, in radians. 0.3 when left out. */
  pitch?: number;
  /** The nearest and farthest scroll takes it, as shares of the visual's own distance. [0.75, 1.3] when left out. */
  zoom?: readonly [number, number];
  /** The buttons that turn it. Middle and right when left out: a Renderer panel keeps the right for its menu. */
  buttons?: readonly PointerButton[];
  /** Radians it turns for a drag the picture's height. 2.5 when left out. */
  speed?: number;
  /** Seconds it takes to ease back once the drag lets go, or null to hold where it was left. 1.5 when left out. */
  settle?: number | null;
  /** Whether scroll moves it in and out. True when left out. */
  scroll?: boolean;
}

/**
 * Where an orbit leaves itself on the camera it turns, so a raycast can turn
 * the camera the same way. On the camera rather than in a map here, since
 * the browser preview bundles each visual apart from the page, with a copy
 * of this module of its own.
 */
const KEY = "roxOrbit";

/** The orbit turning `camera`, if one is. */
export function orbitOf(camera: THREE.Camera): Orbit | undefined {
  const found = camera.userData[KEY];
  return found !== undefined && typeof found.apply === "function" ? found as Orbit : undefined;
}

/** How fast the view follows a drag or a scroll, to 1/e in seconds: enough to smooth rox's 8 ms moves. */
const FOLLOW = 0.08;
/** How long after a drag lets go before the view starts back, in seconds. */
const LINGER = 0.3;
/** How far one line of scroll moves it, as a share of the distance. */
const ZOOM_STEP = 0.08;

const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high);

export class Orbit {
  /** Turned round the vertical now, in radians, eased: what's drawn. A drag to the right makes it positive and turns the scene with the hand. */
  yaw = 0;
  /** Tipped now, in radians, eased. A drag down makes it positive and looks down from above. */
  pitch = 0;
  /** The distance now, as a share of the visual's own, eased. */
  zoom = 1;
  /** Off, it holds where it is and takes no gesture: for a visual that wants the buttons for a while. */
  enabled = true;

  readonly camera: THREE.Camera;
  readonly options: Required<Omit<OrbitOptions, "target">>;
  #target: readonly [number, number, number];

  #toYaw = 0;
  #toPitch = 0;
  #toZoom = 1;
  #idle = Infinity;
  #busy = false;

  /** The visual's own pose, held while the orbit's is drawn. */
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

  /** Whether a drag is turning it now, so a visual can leave that gesture alone. */
  get busy(): boolean {
    return this.#busy;
  }

  /** Back to the visual's own view, eased. */
  reset(): void {
    this.#toYaw = 0;
    this.#toPitch = 0;
    this.#toZoom = 1;
  }

  /** Takes this frame's pointer in. The host calls it before the visual's update. */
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
      // The scene turns with the hand, and a drag down looks down from above.
      this.#toYaw = clamp(this.#toYaw + pointer.moved.x * aspect * o.speed, -o.yaw, o.yaw);
      this.#toPitch = clamp(this.#toPitch + pointer.moved.y * o.speed, -o.pitch, o.pitch);
      this.#idle = 0;
    } else {
      this.#idle += dt;
    }

    // A click of a turning button, with no drag, puts it back at once.
    if (this.enabled && o.buttons.some((button) => pointer.clicked(button))) this.reset();

    if (this.enabled && o.scroll && pointer.scroll.y !== 0) {
      // A flung wheel counts as a few lines, so one flick can't cross the whole range.
      const lines = clamp(pointer.scroll.y, -4, 4);
      this.#toZoom = clamp(this.#toZoom * (1 - ZOOM_STEP) ** lines, o.zoom[0], o.zoom[1]);
    }

    // Let go, it eases back to the visual's own view; the zoom stays.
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

  /** Turns the camera to the orbit's view, holding the visual's own to put back. */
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

    // Round the vertical first, then tipped about the camera's own right,
    // as the turn leaves it, so a view that's already looking down tips
    // further down rather than rolling.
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

  /** Puts the visual's own view back. */
  restore(): void {
    if (!this.#applied) return;
    this.#applied = false;

    if (this.#saved === null) return;
    this.camera.position.copy(this.#saved.position);
    this.camera.quaternion.copy(this.#saved.quaternion);
  }
}
