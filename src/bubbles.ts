// The soap bubbles: a few dozen drifting up from the water, each drawn as a
// camera-facing disc whose shader works out a sphere's surface from the
// disc's own coordinates, so it costs one quad. It shades a thin film's
// rainbow at the rim, the world reflected in it, the window glint a bubble
// throws, and softens the far ones as if out of focus.
//
// Each bubble listens to the part of the spectrum it floats over: the bass
// on the left, the treble on the right, the same row the aurora draws. What
// it hears swells it, brightens its film and makes it wobble, so a melody
// runs through them across the picture. A beat pops a few small ones into
// sparkles and sends new ones up from the water. The pointer pushes them
// aside, and a click pops the one under it.

import type * as THREE from "three/webgpu";

import type { Glass } from "./glass.ts";
import type { Frame, Three } from "./types.ts";

/**
 * Bubbles at the most, drawn in one call: the scene's own count on a wide
 * picture with the Bubbles setting at Many. The quality levels draw fewer.
 */
export const MAX = 128;
const COUNT_AT = [64, 44, 28];
/** How fast a bubble fades in or out when the count it belongs to changes, per second. */
const PRESENCE_RATE = 1.2;
/** How far a pointer pushes, as a fraction of the picture's height. */
const PUSH_RADIUS = 0.22;

interface Bubble {
  x: number;
  y: number;
  z: number;
  radius: number;
  rise: number;
  sway: number;
  phase: number;
  film: number;
  heard: number;
  pushX: number;
  pushY: number;
  /** Seconds since it popped, or -1 while it's whole. */
  popped: number;
}

export type PopHandler = (x: number, y: number, z: number, radius: number) => void;

export class Bubbles {
  readonly object: THREE.Sprite;
  /** Called with each bubble that pops, for the sparkles. */
  onPop: PopHandler = () => {};
  /** The bubbles whose note just came, this frame, for a glint each. */
  readonly singing: number[] = [];

  #three: Three;
  #camera: THREE.PerspectiveCamera;
  #bubbles: Bubble[];
  #order: number[];
  #position: THREE.InstancedBufferAttribute;
  #look: THREE.InstancedBufferAttribute;
  #seed = 7;
  #wasDown = false;
  /** How much of each bubble shows, 0 to 1: a count that changes fades bubbles in and out rather than popping them. */
  #presence = new Float32Array(MAX);
  #begun = false;
  #point = new Float32Array(3);
  #scratch: THREE.Vector3;

  constructor(three: Three, camera: THREE.PerspectiveCamera, glass: Glass) {
    this.#three = three;
    this.#camera = camera;
    this.#scratch = new three.Vector3();
    const { TSL } = three;

    this.#bubbles = Array.from({ length: MAX }, () => this.#spawn(true));
    this.#order = this.#bubbles.map((_, i) => i);

    // Per bubble: where it is and how big, then what it heard, how far out
    // of focus, its film's phase and how faded.
    this.#position = new three.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.#look = new three.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.#position.setUsage(three.DynamicDrawUsage);
    this.#look.setUsage(three.DynamicDrawUsage);
    const at = TSL.instancedDynamicBufferAttribute(this.#position, "vec4") as unknown as THREE.Node<"vec4">;
    const look = TSL.instancedDynamicBufferAttribute(this.#look, "vec4") as unknown as THREE.Node<"vec4">;

    const material = new three.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    material.positionNode = at.xyz;
    material.scaleNode = TSL.vec2(at.w, at.w);

    // Premultiplied: the film's light adds on top of what's behind, while
    // the body only veils it a little.
    material.blending = three.CustomBlending;
    material.blendSrc = three.OneFactor;
    material.blendDst = three.OneMinusSrcAlphaFactor;

    const g = glass.u;
    material.colorNode = TSL.Fn(() => {
      const heard = look.x;
      const blur = look.y;
      const phase = look.z;
      const fade = look.w;

      const q = TSL.uv().mul(2).sub(1);
      const angle = TSL.atan(q.y, q.x);
      const wobble = TSL.sin(angle.mul(3).add(g.time.mul(4)).add(phase.mul(9))).mul(heard).mul(0.045)
        .add(TSL.sin(angle.mul(2).sub(g.time.mul(1.3)).add(phase.mul(5))).mul(0.015));
      const r = q.length().mul(TSL.float(1).add(wobble));

      const soft = TSL.mix(0.035, 0.3, blur);
      const shape = TSL.float(1).sub(TSL.smoothstep(TSL.float(1).sub(soft), 1, r));
      const inside = TSL.min(r, 0.999);
      const nz = TSL.sqrt(TSL.float(1).sub(inside.mul(inside)));
      const normal = TSL.vec3(q.x, q.y, nz).normalize();

      // The world mirrored in the surface, strongest at the grazing rim.
      const reflected = TSL.vec3(normal.x.mul(nz).mul(2), normal.y.mul(nz).mul(2), nz.mul(nz).mul(2).sub(1));
      const fresnel = TSL.pow(TSL.float(1).sub(nz), 2.4);
      const env = glass.env(reflected);

      // The film: thin in the middle, thicker toward the rim, swirling as
      // it drains. Its bands turn with what the bubble hears.
      const swirl = TSL.sin(q.x.mul(3.1).add(g.time.mul(0.35)).add(phase.mul(6)))
        .mul(TSL.sin(q.y.mul(2.6).sub(g.time.mul(0.27)).add(phase.mul(4)))).mul(0.22);
      const thickness = TSL.float(1).sub(nz).mul(0.75).add(swirl).add(phase).add(heard.mul(0.25)).add(
        q.y.mul(0.15),
      );
      const film = TSL.mix(glass.film(thickness), g.accent, g.accentLean.mul(0.5));
      const rim = TSL.pow(TSL.smoothstep(0.62, 0.985, r), 2);

      // The window glint up and to the left, a small one low on the right,
      // and an arc along the upper rim, as the look's own bubble has them.
      const sharp = TSL.float(1).sub(blur.mul(0.6));
      const main = q.sub(TSL.vec2(-0.36, 0.4)).div(TSL.vec2(0.28, 0.17));
      const glint = TSL.exp(main.dot(main).mul(-1.6).mul(sharp));
      const back = q.sub(TSL.vec2(0.44, -0.46)).div(TSL.vec2(0.12, 0.08));
      const backGlint = TSL.exp(back.dot(back).mul(-1.6).mul(sharp)).mul(0.5);
      const arc = TSL.exp(r.sub(0.86).div(0.05).pow(2).negate()).mul(
        TSL.smoothstep(-0.2, 0.6, q.y.sub(q.x.mul(0.3))),
      ).mul(0.3);
      const shine = glint.mul(0.95).add(backGlint).add(arc).mul(TSL.float(0.7).add(heard.mul(0.6)));

      const light = env.mul(fresnel.mul(0.9).add(0.06))
        .add(film.mul(rim).mul(TSL.float(0.38).add(heard.mul(2.2))))
        .add(film.mul(TSL.float(1).sub(r.mul(r))).mul(heard).mul(0.22))
        .add(TSL.vec3(1, 1, 1).mul(shine).mul(TSL.float(1).sub(g.night.mul(0.35))));
      const veil = TSL.float(0.04).add(rim.mul(0.4)).add(fresnel.mul(0.15));
      const cover = shape.mul(fade);
      return TSL.vec4(light.mul(cover), TSL.clamp(veil, 0, 1).mul(cover));
    })();

    // One sprite drawn `count` times, one per bubble.
    const sprite = new three.Sprite(material);
    sprite.count = MAX;
    sprite.frustumCulled = false;
    this.object = sprite;
  }

  /** Bubbles the frame wants, by quality, how wide the picture is and the Bubbles setting. */
  #active(f: Frame): number {
    const wide = Math.min(Math.max(f.aspect / (16 / 9), 0.55), 1.25);
    return Math.min(Math.round(COUNT_AT[f.quality] * wide * f.bubbles), MAX);
  }

  #random(): number {
    this.#seed = (this.#seed * 16807) % 2147483647;
    return this.#seed / 2147483647;
  }

  /** Half the picture's height and width at depth `z`. */
  #half(z: number): [number, number] {
    const camera = this.#camera;
    const h = Math.tan(((camera.fov / 2) * Math.PI) / 180) * (10 - z);
    return [h, h * camera.aspect];
  }

  /** A new bubble, anywhere at first, or below the bottom to rise in. */
  #spawn(anywhere: boolean, into?: Bubble): Bubble {
    const z = -7 + this.#random() * 9;
    const [h, w] = this.#half(z);
    const radius = 0.07 + 0.6 * this.#random() ** 3;
    const bubble: Bubble = into ?? {} as Bubble;

    Object.assign(bubble, {
      x: (this.#random() * 2 - 1) * w * 0.95,
      y: anywhere ? (this.#random() * 2 - 1) * h : -h - radius - this.#random() * h * 0.3,
      z,
      radius,
      rise: 0.18 + this.#random() * 0.32,
      sway: 0.15 + this.#random() * 0.35,
      phase: this.#random(),
      film: this.#random(),
      heard: 0,
      pushX: 0,
      pushY: 0,
      popped: -1,
    });
    return bubble;
  }

  /** Pops `n` of the smaller bubbles that are on show. */
  #popSome(n: number, active: number): void {
    const small = this.#bubbles.slice(0, active).filter((b) => b.popped < 0 && b.radius < 0.32);
    for (let k = 0; k < n && small.length > 0; k++) {
      const pick = small.splice(Math.floor(this.#random() * small.length), 1)[0];
      this.#pop(pick);
    }
  }

  #pop(bubble: Bubble): void {
    bubble.popped = 0;
    this.onPop(bubble.x, bubble.y, bubble.z, bubble.radius);
  }

  /** Where a bubble shows on the picture, -1 to 1 across and up. */
  #project(b: Bubble): THREE.Vector3 {
    return this.#scratch.set(b.x, b.y, b.z).project(this.#camera);
  }

  /** A whole bubble's glint, in world space, for the star glints. */
  glintOf(index: number): Float32Array | null {
    const b = this.#bubbles[index];
    if (b === undefined || b.popped >= 0 || this.#presence[index] < 0.5) return null;
    this.#point.set([b.x - b.radius * 0.36, b.y + b.radius * 0.4, b.z + b.radius * 0.6]);
    return this.#point;
  }

  update(f: Frame, pointer: { x: number; y: number; down: boolean } | null): void {
    const active = this.#active(f);
    this.singing.length = 0;

    // The first frame shows its bubbles at once. After it, a bubble past
    // the count fades away and one under it fades in where it floats.
    const presence = this.#presence;
    const fade = this.#begun ? Math.min(f.dt * PRESENCE_RATE, 1) : 1;
    this.#begun = true;
    let shown = 0;
    for (let i = 0; i < MAX; i++) {
      const want = i < active ? 1 : 0;
      presence[i] += Math.sign(want - presence[i]) * Math.min(Math.abs(want - presence[i]), fade);
      if (presence[i] > 0) shown = i + 1;
    }
    const calm = f.playing ? 0.55 + f.level * 0.7 : 0.4;

    // A click pops the bubble under the pointer, the nearest one in front.
    const pressed = pointer?.down === true && !this.#wasDown;
    this.#wasDown = pointer?.down === true;
    const at = pointer ? { x: pointer.x * 2 - 1, y: 1 - pointer.y * 2 } : null;
    if (pressed && at !== null) {
      let best: Bubble | null = null;
      for (const b of this.#bubbles.slice(0, active)) {
        if (b.popped >= 0) continue;
        const p = this.#project(b);
        const [h] = this.#half(b.z);
        const reach = (b.radius / h) * 1.3;
        const d = Math.hypot((p.x - at.x) * this.#camera.aspect, p.y - at.y);
        if (d < reach && (best === null || b.z > best.z)) best = b;
      }
      if (best !== null) this.#pop(best);
    }

    // A beat pops a few of the small ones and sends new ones up.
    if (f.hit && f.beat > 0.3) {
      this.#popSome(1 + Math.round(f.beat * 2), active);
      for (let k = 0; k < 2; k++) {
        const b = this.#bubbles[Math.floor(this.#random() * active)];
        if (b.popped < 0 && b.y > 0) this.#spawn(false, b).rise *= 1.6;
      }
    }

    for (let i = 0; i < shown; i++) {
      const b = this.#bubbles[i];
      const [h, w] = this.#half(b.z);

      if (b.popped >= 0) {
        b.popped += f.dt;
        if (b.popped > 0.18) this.#spawn(false, b);
        continue;
      }

      // Up, with a sway, faster with the music and slow at rest.
      b.y += b.rise * calm * f.dt;
      b.x += Math.sin(f.elapsed * b.sway + b.phase * 6.28) * 0.12 * f.dt;

      // The pointer pushes it aside, by how near it is on the picture.
      const p = this.#project(b);
      if (at !== null) {
        const dx = (p.x - at.x) * this.#camera.aspect;
        const dy = p.y - at.y;
        const d = Math.hypot(dx, dy);
        if (d < PUSH_RADIUS * 2 && d > 1e-4) {
          const push = (1 - d / (PUSH_RADIUS * 2)) ** 2 * 3 * h;
          b.pushX += (dx / d) * push * f.dt;
          b.pushY += (dy / d) * push * f.dt;
        }
      }
      b.pushX *= Math.exp(-f.dt * 1.5);
      b.pushY *= Math.exp(-f.dt * 1.5);
      b.x += b.pushX * f.dt;
      b.y += b.pushY * f.dt;

      // What it hears: the row at the point across the picture it floats
      // over. Quick to swell, slower to let go.
      const target = f.listener.freshAt(p.x * 0.5 + 0.5);
      const was = b.heard;
      b.heard += (target - b.heard) * Math.min(f.dt * (target > b.heard ? 18 : 4), 1);
      if (was < 0.5 && b.heard >= 0.5) this.singing.push(i);

      if (b.y - b.radius > h || Math.abs(b.x) > w * 1.3) this.#spawn(false, b);
    }

    // Far to near, so each veils the ones behind it. A bubble faded out
    // entirely isn't drawn.
    const order = this.#order;
    order.length = 0;
    for (let i = 0; i < shown; i++) if (presence[i] > 0) order.push(i);
    order.sort((a, b) => this.#bubbles[a].z - this.#bubbles[b].z);

    const position = this.#position.array as Float32Array;
    const look = this.#look.array as Float32Array;
    order.forEach((index, slot) => {
      const b = this.#bubbles[index];
      const swell = 1 + b.heard * 0.55 + (b.radius > 0.5 ? f.bass * 0.06 : 0);
      const popping = b.popped >= 0 ? 1 + b.popped * 1.2 : 1;
      position.set([b.x, b.y, b.z, b.radius * 2 * swell * popping], slot * 4);

      const blur = Math.min(Math.abs(b.z - 0.5) / 6.5, 1) ** 1.3;
      const fade = (b.popped >= 0 ? Math.max(1 - b.popped / 0.18, 0) : 1) * presence[index];
      look.set([b.heard, blur, b.film, fade * (1 - blur * 0.35)], slot * 4);
    });
    this.#position.needsUpdate = true;
    this.#look.needsUpdate = true;
    this.object.count = order.length;
  }
}
