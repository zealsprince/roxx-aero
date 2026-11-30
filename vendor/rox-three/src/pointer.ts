import type * as THREE from "three/webgpu";

import { orbitOf } from "./orbit.ts";
import type { Three } from "./visual.ts";

export type PointerButton = "left" | "middle" | "right" | "back" | "forward";

export const BUTTONS: readonly PointerButton[] = ["left", "middle", "right", "back", "forward"];

export interface PointerEvent {
  readonly kind: "move" | "down" | "up" | "scroll" | "leave";
  readonly x: number;
  readonly y: number;
  readonly button: PointerButton | null;
  readonly dx: number;
  readonly dy: number;
}

export interface Pointer {
  readonly over: boolean;
  readonly x: number;
  /** 0 to 1 from the picture's top, where it was last seen. */
  readonly y: number;
  readonly buttons: Readonly<Record<PointerButton, boolean>>;
  readonly down: boolean;
  readonly moved: { readonly x: number; readonly y: number };
  /** Lines scrolled since the last frame. `y` above 0 is the wheel turned up. */
  readonly scroll: { readonly x: number; readonly y: number };

  readonly events: readonly PointerEvent[];
  pressed(button?: PointerButton): boolean;
  released(button?: PointerButton): boolean;
  clicked(button?: PointerButton): boolean;
  dragging(button?: PointerButton): boolean;
  ndc(into?: THREE.Vector2): THREE.Vector2;
  raycaster(camera: THREE.Camera): THREE.Raycaster;
}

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

    const orbit = orbitOf(camera);
    orbit?.apply();
    camera.updateMatrixWorld();
    this.#raycaster.setFromCamera(this.ndc(), camera);
    orbit?.restore();
    camera.updateMatrixWorld();

    return this.#raycaster;
  }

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
