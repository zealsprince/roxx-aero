// The pointer as a visual reads it, built from rox's pointer lines. Lines
// arrive between frames, any number of them, and the host steps this once a
// frame, so a press and its release inside one frame still show as both, and
// a drag is told from a click by how far the pointer went while held.
//
// rox sends the pointer only while it's over the picture, outside design
// mode, and never to a backdrop. A Renderer panel keeps the right button for
// its own menu. So nothing here is anything a visual can count on: with no
// pointer, `over` stays false and every edge stays quiet.

import type * as THREE from "three/webgpu";

import { orbitOf } from "./orbit.ts";
import type { Three } from "./visual.ts";

export type PointerButton = "left" | "middle" | "right" | "back" | "forward";

export const BUTTONS: readonly PointerButton[] = ["left", "middle", "right", "back", "forward"];

/** One of rox's pointer lines, in the order it came. */
export interface PointerEvent {
  readonly kind: "move" | "down" | "up" | "scroll" | "leave";
  /** Where it happened, 0 to 1 from the picture's top left. A leave keeps the last place. */
  readonly x: number;
  readonly y: number;
  /** The button a `down` or `up` names, else null. */
  readonly button: PointerButton | null;
  /** A scroll's lines, across and down as rox sends them. 0 for anything else. */
  readonly dx: number;
  readonly dy: number;
}

export interface Pointer {
  /** Whether the pointer is over the picture now. */
  readonly over: boolean;
  /** 0 to 1 across the picture from its left, where it was last seen. */
  readonly x: number;
  /** 0 to 1 down the picture from its top, where it was last seen. */
  readonly y: number;
  /** Which buttons are held now. A leave lets go of all of them. */
  readonly buttons: Readonly<Record<PointerButton, boolean>>;
  /** The left button is held. */
  readonly down: boolean;
  /** How far it moved since the last frame, in the same 0 to 1 units, while over the picture. */
  readonly moved: { readonly x: number; readonly y: number };
  /** The lines scrolled since the last frame, summed, as rox sends them: `y` above 0 is the wheel turned up. */
  readonly scroll: { readonly x: number; readonly y: number };
  /** Every line since the last frame, oldest first. */
  readonly events: readonly PointerEvent[];
  /** `button` went down since the last frame. */
  pressed(button?: PointerButton): boolean;
  /** `button` came up since the last frame, or was let go by a leave. */
  released(button?: PointerButton): boolean;
  /** `button` came up since the last frame having barely moved since it went down. */
  clicked(button?: PointerButton): boolean;
  /** `button` is held and has moved past a click's slop since it went down. */
  dragging(button?: PointerButton): boolean;
  /** The point in normalised device coordinates, -1 to 1 with y up, for three's `Raycaster`. */
  ndc(into?: THREE.Vector2): THREE.Vector2;
  /**
   * A raycaster through the point from `camera` as it's drawn this frame,
   * the scene's orbit included. The same one each call, set again.
   */
  raycaster(camera: THREE.Camera): THREE.Raycaster;
}

/**
 * How far a held button can move and still count as a click, as a share
 * of the picture's height. About 6 pixels in a 720-pixel picture.
 */
export const CLICK_SLOP = 0.008;

type Flags = Record<PointerButton, boolean>;

const none = (): Flags => ({ left: false, middle: false, right: false, back: false, forward: false });

const buttonOf = (name: string | null): PointerButton | null =>
  BUTTONS.includes(name as PointerButton) ? name as PointerButton : null;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class PointerState implements Pointer {
  over = false;
  x = 0.5;
  y = 0.5;
  readonly buttons: Flags = none();
  readonly moved = { x: 0, y: 0 };
  readonly scroll = { x: 0, y: 0 };
  readonly events: PointerEvent[] = [];

  #three: Three;
  #incoming: PointerEvent[] = [];
  #pressed: Flags = none();
  #released: Flags = none();
  #clicked: Flags = none();
  #dragged: Flags = none();
  /** Where each held button went down, for telling a drag from a click. */
  #from: Record<PointerButton, { x: number; y: number } | null> = {
    left: null,
    middle: null,
    right: null,
    back: null,
    forward: null,
  };
  #ndc: THREE.Vector2;
  #raycaster: THREE.Raycaster | null = null;

  constructor(three: Three) {
    this.#three = three;
    this.#ndc = new three.Vector2();
  }

  get down(): boolean {
    return this.buttons.left;
  }

  /** One of rox's pointer lines, kept for the next step. */
  take(kind: string, x: number | null, y: number | null, button: string | null, dx = 0, dy = 0): void {
    if (kind !== "move" && kind !== "down" && kind !== "up" && kind !== "scroll" && kind !== "leave") return;

    const at = x !== null && y !== null;
    this.#incoming.push({
      kind,
      x: at ? clamp01(x) : this.#lastX(),
      y: at ? clamp01(y) : this.#lastY(),
      button: kind === "down" || kind === "up" ? buttonOf(button) : null,
      dx: kind === "scroll" ? dx : 0,
      dy: kind === "scroll" ? dy : 0,
    });
  }

  /**
   * Turns the lines since the last step into this frame's state. `aspect` is
   * the picture's width over its height, so the click slop is a distance on
   * the picture rather than a share of each side.
   */
  step(aspect: number): void {
    const startX = this.x;
    const startY = this.y;
    const wasOver = this.over;

    this.events.length = 0;
    this.moved.x = 0;
    this.moved.y = 0;
    this.scroll.x = 0;
    this.scroll.y = 0;
    for (const button of BUTTONS) {
      this.#pressed[button] = false;
      this.#released[button] = false;
      this.#clicked[button] = false;
    }

    for (const event of this.#incoming) {
      this.events.push(event);

      if (event.kind === "leave") {
        // A leave ends any press, and none of them was a click.
        for (const button of BUTTONS) {
          if (this.buttons[button]) this.#released[button] = true;
          this.#let(button);
        }
        this.over = false;
        continue;
      }

      this.over = true;
      this.x = event.x;
      this.y = event.y;
      this.#travel(aspect);

      if (event.kind === "scroll") {
        this.scroll.x += event.dx;
        this.scroll.y += event.dy;
      }

      const button = event.button;
      if (button === null) continue;

      if (event.kind === "down") {
        this.buttons[button] = true;
        this.#pressed[button] = true;
        this.#dragged[button] = false;
        this.#from[button] = { x: event.x, y: event.y };
      } else if (this.buttons[button]) {
        // An up with no down before it is a press that started elsewhere,
        // which is neither a release of anything held here nor a click.
        this.#released[button] = true;
        this.#clicked[button] = !this.#dragged[button];
        this.#let(button);
      }
    }
    this.#incoming.length = 0;

    if (wasOver && this.over) {
      this.moved.x = this.x - startX;
      this.moved.y = this.y - startY;
    }
  }

  pressed(button: PointerButton = "left"): boolean {
    return this.#pressed[button];
  }

  released(button: PointerButton = "left"): boolean {
    return this.#released[button];
  }

  clicked(button: PointerButton = "left"): boolean {
    return this.#clicked[button];
  }

  dragging(button: PointerButton = "left"): boolean {
    return this.buttons[button] && this.#dragged[button];
  }

  ndc(into: THREE.Vector2 = this.#ndc): THREE.Vector2 {
    return into.set(this.x * 2 - 1, 1 - this.y * 2);
  }

  raycaster(camera: THREE.Camera): THREE.Raycaster {
    this.#raycaster ??= new this.#three.Raycaster();

    // The ray goes from the camera as it's drawn, which an orbit turns
    // after the visual's update, so it's turned the same way for the cast.
    const orbit = orbitOf(camera);
    orbit?.apply();
    camera.updateMatrixWorld();
    this.#raycaster.setFromCamera(this.ndc(), camera);
    orbit?.restore();
    camera.updateMatrixWorld();

    return this.#raycaster;
  }

  /** Marks each held button dragged once the pointer has gone past the slop from where it went down. */
  #travel(aspect: number): void {
    for (const button of BUTTONS) {
      const from = this.#from[button];
      if (!this.buttons[button] || from === null || this.#dragged[button]) continue;

      const far = Math.hypot((this.x - from.x) * aspect, this.y - from.y);
      if (far > CLICK_SLOP) this.#dragged[button] = true;
    }
  }

  #let(button: PointerButton): void {
    this.buttons[button] = false;
    this.#dragged[button] = false;
    this.#from[button] = null;
  }

  #lastX(): number {
    return this.#incoming.at(-1)?.x ?? this.x;
  }

  #lastY(): number {
    return this.#incoming.at(-1)?.y ?? this.y;
  }
}
