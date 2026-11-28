// The lens flare, over everything: ghosts strung along the line from the sun
// through the picture's centre, each a soft disc with a rainbow fringe, a
// short star of streaks on the sun itself, and a faint streak across. It
// brightens with the level and flashes a little on the beat. The moon gets a
// dim one. Drawn as one quad covering the picture, added on top.

import type * as THREE from "three/webgpu";

import { SUN_UV } from "./sky.ts";
import type { Frame, Three } from "./types.ts";

type F = THREE.Node<"float">;

/** Each ghost: how far along the line through the centre, how big, how bright. */
const GHOSTS = [
  [-0.28, 0.035, 0.5],
  [0.42, 0.06, 0.28],
  [0.7, 0.022, 0.6],
  [1.05, 0.1, 0.18],
  [1.4, 0.045, 0.32],
] as const;

export class Flare {
  readonly object: THREE.Mesh;
  #strength: THREE.UniformNode<"float", number>;
  #aspect: THREE.UniformNode<"float", number>;
  #lean: THREE.UniformNode<"vec2", THREE.Vector2>;
  #zoom: THREE.UniformNode<"float", number>;

  constructor(three: Three) {
    const { TSL } = three;
    this.#strength = TSL.uniform(0.5);
    this.#aspect = TSL.uniform(16 / 9);
    this.#lean = TSL.uniform(new three.Vector2());
    this.#zoom = TSL.uniform(1);
    const strength = this.#strength;
    const aspect = this.#aspect;

    const material = new three.MeshBasicNodeMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    material.blending = three.AdditiveBlending;

    // The quad covers the picture whatever the camera does.
    material.vertexNode = TSL.vec4(TSL.positionGeometry.xy, 0, 1);

    material.colorNode = TSL.Fn(() => {
      // Read where the sky is, so the ghosts stay strung from its sun.
      const uv = TSL.screenUV.sub(0.5).mul(this.#zoom).add(0.5).add(this.#lean);
      const toAspect = (v: THREE.Node<"vec2">) => TSL.vec2(v.x.mul(aspect), v.y);
      const sun = TSL.vec2(SUN_UV.x, SUN_UV.y);
      const centre = TSL.vec2(0.5, 0.5);
      const light = TSL.vec3(0, 0, 0).toVar();

      for (const [along, size, bright] of GHOSTS) {
        const at = sun.add(centre.sub(sun).mul(1 + along));
        const r: F = toAspect(uv.sub(at)).length().div(size);
        const disc = TSL.smoothstep(1, 0.75, r).mul(0.5);
        const fringe = TSL.exp(r.sub(0.92).div(0.07).pow(2).negate());
        const hue = TSL.cos(TSL.vec3(0, 0.33, 0.67).add(r.mul(1.4)).mul(Math.PI * 2)).mul(0.5).add(0.5);
        light.addAssign(TSL.vec3(0.7, 0.9, 1).mul(disc).add(hue.mul(fringe).mul(0.6)).mul(bright));
      }

      // A star of six streaks on the sun, and a streak along the horizontal.
      const d = toAspect(uv.sub(sun));
      const r = d.length();
      const angle = TSL.atan(d.y, d.x);
      const streaks = TSL.pow(TSL.cos(angle.mul(3)).abs(), 60).mul(TSL.exp(r.mul(-14)));
      const across = TSL.exp(d.y.div(0.004).pow(2).negate()).mul(TSL.exp(d.x.abs().mul(-3.5))).mul(0.35);
      light.addAssign(TSL.vec3(1, 0.97, 0.9).mul(streaks.add(across)));

      return TSL.vec4(light.mul(strength), 1);
    })();

    const mesh = new three.Mesh(new three.PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1000;
    this.object = mesh;
  }

  update(f: Frame): void {
    this.#aspect.value = f.aspect;
    this.#lean.value.set(f.lean.x * 0.012 - f.view.yaw * 0.12, f.lean.y * 0.008 - f.view.pitch * 0.18);
    this.#zoom.value = 1 + (f.view.zoom - 1) * 0.35;
    const level = (0.35 + f.level * 0.35 + f.beat * 0.25) * (1 - 0.8 * f.night);
    this.#strength.value = f.quality >= 2 ? 0 : level;
  }
}
