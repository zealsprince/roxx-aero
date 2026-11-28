// Small lights, all in one additive draw: dust drifting in the sunlight,
// soft bokeh discs far behind, four-point star glints on the bubbles'
// highlights when the highs ring, and the sparkles a bubble bursts into.
// The highs make the dust and bokeh twinkle. Each mote is a camera-facing
// quad whose shader draws its shape from its kind. The dust drifts aside
// from the pointer and rides a drag's air the way the bubbles do.

import type * as THREE from "three/webgpu";

import type { Bubbles, Touch } from "./bubbles.ts";
import type { Frame, Three } from "./types.ts";

const DUST = 150;
const BOKEH = 22;
const SPARKS = 220;
export const MAX = DUST + BOKEH + SPARKS;
/** Dust drawn at each quality level. Sparks are few and short-lived, so they stay. */
const DUST_AT = [150, 90, 40];

const KIND = { dust: 0, bokeh: 1, star: 2, spark: 3 } as const;

/** How far round the pointer dust drifts aside, and round a drag's path rides its air, as a fraction of the picture's height. */
const SHY_RADIUS = 0.16;
const STIR_RADIUS = 0.3;

interface Mote {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  /** Seconds left for a star or a spark, which fade as they go. */
  life: number;
  span: number;
  hue: number;
  /** What the pointer adds to its drift, in world units a second, fading. */
  px: number;
  py: number;
}

export class Motes {
  readonly object: THREE.Sprite;
  #camera: THREE.PerspectiveCamera;
  #motes: Mote[];
  #position: THREE.InstancedBufferAttribute;
  #look: THREE.InstancedBufferAttribute;
  #seed = 3;
  #nextSpark = DUST + BOKEH;
  #highWas = 0;
  #idleGlint = 2;
  #scratch: THREE.Vector3;

  constructor(three: Three, camera: THREE.PerspectiveCamera) {
    const { TSL } = three;
    this.#camera = camera;
    this.#scratch = new three.Vector3();

    this.#motes = Array.from({ length: MAX }, (_, i) => {
      const kind = i < DUST ? KIND.dust : i < DUST + BOKEH ? KIND.bokeh : KIND.spark;
      return this.#place({ kind } as Mote, true);
    });

    this.#position = new three.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.#look = new three.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.#position.setUsage(three.DynamicDrawUsage);
    this.#look.setUsage(three.DynamicDrawUsage);
    const at = TSL.instancedDynamicBufferAttribute(this.#position, "vec4") as unknown as THREE.Node<"vec4">;
    const look = TSL.instancedDynamicBufferAttribute(this.#look, "vec4") as unknown as THREE.Node<"vec4">;

    const material = new three.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    material.blending = three.AdditiveBlending;
    material.positionNode = at.xyz;
    material.scaleNode = TSL.vec2(at.w, at.w);
    material.rotationNode = look.z;

    material.colorNode = TSL.Fn(() => {
      const kind = look.x;
      const bright = look.y;
      const hue = look.w;
      const q = TSL.uv().mul(2).sub(1);
      const r = q.length();

      const dust = TSL.exp(r.mul(r).mul(-9));
      const bokeh = TSL.smoothstep(1, 0.86, r).mul(
        TSL.float(0.3).add(TSL.smoothstep(0.55, 0.95, r).mul(0.45)),
      );
      const arms = TSL.max(
        TSL.exp(q.y.abs().mul(-34)).mul(TSL.float(1).sub(q.x.abs())),
        TSL.exp(q.x.abs().mul(-34)).mul(TSL.float(1).sub(q.y.abs())),
      );
      const diagonal = TSL.vec2(q.x.add(q.y), q.x.sub(q.y)).mul(0.7071);
      const thin = TSL.max(
        TSL.exp(diagonal.y.abs().mul(-60)).mul(TSL.float(1).sub(diagonal.x.abs())),
        TSL.exp(diagonal.x.abs().mul(-60)).mul(TSL.float(1).sub(diagonal.y.abs())),
      ).mul(0.35);
      const star = arms.add(thin).add(TSL.exp(r.mul(r).mul(-40)).mul(1.2));

      const shape = TSL.select(
        kind.lessThan(0.5),
        dust,
        TSL.select(kind.lessThan(1.5), bokeh, star),
      );

      // Sparks take a rainbow hue, stars and dust stay near white, bokeh
      // takes the soft aqua of the look's own.
      const rainbow = TSL.cos(TSL.vec3(0, 0.33, 0.67).add(hue).mul(Math.PI * 2)).mul(0.35).add(0.75);
      const tint = TSL.select(
        kind.greaterThan(2.5),
        rainbow,
        TSL.select(
          kind.greaterThan(0.5).and(kind.lessThan(1.5)),
          TSL.vec3(0.62, 0.95, 1),
          TSL.vec3(1, 0.98, 0.92),
        ),
      );
      return TSL.vec4(tint.mul(shape).mul(bright), 1);
    })();

    const sprite = new three.Sprite(material);
    sprite.count = MAX;
    sprite.frustumCulled = false;
    this.object = sprite;
  }

  #random(): number {
    this.#seed = (this.#seed * 16807) % 2147483647;
    return this.#seed / 2147483647;
  }

  #half(z: number): [number, number] {
    const h = Math.tan(((this.#camera.fov / 2) * Math.PI) / 180) * (10 - z);
    return [h, h * this.#camera.aspect];
  }

  #place(m: Mote, anywhere: boolean): Mote {
    const far = m.kind === KIND.bokeh;
    m.z = far ? -14 + this.#random() * 5 : -6 + this.#random() * 13;
    const [h, w] = this.#half(m.z);
    m.x = (this.#random() * 2 - 1) * w;
    m.y = anywhere ? (this.#random() * 2 - 1) * h : -h;
    m.vx = (this.#random() - 0.5) * 0.06;
    m.vy = 0.02 + this.#random() * 0.06;
    m.size = far ? 0.8 + this.#random() ** 2 * 2.8 : 0.025 + this.#random() * 0.05;
    m.phase = this.#random() * 6.28;
    m.life = m.kind >= KIND.star ? 0 : 1;
    m.span = 1;
    m.hue = this.#random();
    m.px = 0;
    m.py = 0;
    return m;
  }

  /** A burst of sparks where a bubble popped. */
  burst(x: number, y: number, z: number, radius: number): void {
    const count = 8 + Math.round(radius * 18);
    for (let k = 0; k < count; k++) {
      const m = this.#motes[this.#nextSpark];
      this.#nextSpark = this.#nextSpark + 1 >= MAX ? DUST + BOKEH : this.#nextSpark + 1;

      const angle = (k / count) * Math.PI * 2 + this.#random() * 0.4;
      const speed = (0.6 + this.#random() * 0.9) * (0.5 + radius);
      Object.assign(m, {
        kind: KIND.spark,
        x: x + Math.cos(angle) * radius * 0.8,
        y: y + Math.sin(angle) * radius * 0.8,
        z,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 0.06 + this.#random() * 0.1 + radius * 0.08,
        life: 0.45 + this.#random() * 0.4,
        phase: this.#random() * 6.28,
        hue: this.#random(),
      });
      m.span = m.life;
    }
  }

  /** A star glint at a point, for a bubble's highlight. */
  glint(at: Float32Array, size: number): void {
    const m = this.#motes[this.#nextSpark];
    this.#nextSpark = this.#nextSpark + 1 >= MAX ? DUST + BOKEH : this.#nextSpark + 1;
    Object.assign(m, {
      kind: KIND.star,
      x: at[0],
      y: at[1],
      z: at[2],
      vx: 0,
      vy: 0,
      size,
      life: 0.55,
      phase: this.#random() * 0.8,
      hue: 0,
    });
    m.span = m.life;
  }

  update(f: Frame, bubbles: Bubbles, touch: Touch): void {
    // The highs ringing light star glints on a few bubbles' highlights; at
    // rest one comes now and then, so the glass still catches the sun.
    const rise = f.high - this.#highWas;
    this.#highWas = f.high;
    this.#idleGlint -= f.dt;
    const glints = rise > 0.06 && f.high > 0.45 ? 1 + Math.round(f.high * 2) : this.#idleGlint < 0 ? 1 : 0;
    if (this.#idleGlint < 0) this.#idleGlint = 1.5 + this.#random() * 2.5;
    for (let k = 0; k < glints; k++) {
      const at = bubbles.glintOf(Math.floor(this.#random() * 60));
      if (at !== null) this.glint(at, 0.35 + f.high * 0.5);
    }

    // A bubble whose note just came catches a glint, so a melody shows as
    // glints running across the picture with it.
    for (const index of bubbles.singing.slice(0, 4)) {
      const at = bubbles.glintOf(index);
      if (at !== null) this.glint(at, 0.45);
    }

    const dust = DUST_AT[f.quality];
    const twinkleWith = 0.55 + f.high * 1.3;
    const night = f.night;
    const position = this.#position.array as Float32Array;
    const look = this.#look.array as Float32Array;

    let slot = 0;
    this.#motes.forEach((m, i) => {
      if (m.kind === KIND.dust && i >= dust) return;

      let bright = 0;
      let size = m.size;
      let spin = 0;

      if (m.kind === KIND.dust || m.kind === KIND.bokeh) {
        const [h, w] = this.#half(m.z);
        if (m.kind === KIND.dust && touch.at !== null) this.#touch(m, touch, f.dt, h, w);
        m.px *= Math.exp(-f.dt * 1.2);
        m.py *= Math.exp(-f.dt * 1.2);

        m.x += (m.vx + m.px) * f.dt;
        m.y += (m.vy * (m.kind === KIND.bokeh ? 0.4 : 1) + m.py) * f.dt;
        if (m.y > h || Math.abs(m.x) > w * 1.1) this.#place(m, false);

        const twinkle = 0.5 + 0.5 * Math.sin(f.elapsed * (1.2 + (i % 7) * 0.4) + m.phase);
        bright = m.kind === KIND.dust
          ? (0.25 + 0.75 * twinkle) * twinkleWith * (0.7 + 0.5 * night)
          : (0.05 + 0.06 * twinkle) * (0.8 + f.high * 1.4) * (1 + night * 0.6);
      } else if (m.life > 0) {
        m.life -= f.dt;
        const left = Math.max(m.life / m.span, 0);
        m.x += m.vx * f.dt;
        m.y += m.vy * f.dt;
        m.vx *= Math.exp(-f.dt * 3);
        m.vy = m.vy * Math.exp(-f.dt * 3) - f.dt * 0.4;
        bright = m.kind === KIND.star ? Math.sin(left * Math.PI) * 1.6 : left * left * 1.4;
        size = m.size * (m.kind === KIND.star ? 0.6 + 0.4 * Math.sin(left * Math.PI) : 0.7 + 0.3 * left);
        spin = m.phase + (1 - left) * 0.5;
      } else {
        return;
      }

      position.set([m.x, m.y, m.z, size], slot * 4);
      look.set([m.kind, bright, spin, m.hue], slot * 4);
      slot++;
    });

    this.#position.needsUpdate = true;
    this.#look.needsUpdate = true;
    this.object.count = slot;
  }

  /** A dust mote near the pointer drifts aside from it, and one near a drag's path rides its air. */
  #touch(m: Mote, touch: Touch, dt: number, h: number, w: number): void {
    const at = touch.at!;
    const p = this.#scratch.set(m.x, m.y, m.z).project(this.#camera);
    const dx = (p.x - at.x) * this.#camera.aspect;
    const dy = p.y - at.y;
    const d = Math.hypot(dx, dy);

    if (d < SHY_RADIUS && d > 1e-4) {
      const push = (1 - d / SHY_RADIUS) ** 2 * 0.9 * h;
      m.px += (dx / d) * push * dt;
      m.py += (dy / d) * push * dt;
    }
    if (touch.stir !== null && d < STIR_RADIUS && dt > 0) {
      const share = (1 - d / STIR_RADIUS) ** 2 * 0.7 * Math.min(dt * 8, 1);
      m.px += ((touch.stir.x * w) / dt - m.px) * share;
      m.py += ((touch.stir.y * h) / dt - m.py) * share;
    }
  }
}
