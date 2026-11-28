// What the glass reflects: a small analytic world around the scene, the sky
// overhead, the bright horizon, the hills and water below, the sun or the
// moon, and at night the aurora's colours across the upper half. Bubbles and
// orbs both read it by the direction a ray leaves their surface, so they
// catch the same light the picture behind them shows.

import type * as THREE from "three/webgpu";

import { AURORA, DAY, NIGHT } from "./palette.ts";
import { SUN_UV } from "./sky.ts";
import type { Frame, Three } from "./types.ts";

type F = THREE.Node<"float">;
type V3 = THREE.Node<"vec3">;

export class Glass {
  readonly u: ReturnType<typeof uniforms>;
  #three: Three;
  #colours: Record<string, [THREE.Color, THREE.Color]>;

  constructor(three: Three) {
    this.#three = three;
    this.u = uniforms(three);

    const pair = (day: string, night: string): [THREE.Color, THREE.Color] => [
      new three.Color(day),
      new three.Color(night),
    ];
    this.#colours = {
      top: pair(DAY.sky[0], NIGHT.sky[0]),
      middle: pair(DAY.sky[2], NIGHT.sky[2]),
      glow: pair(DAY.glow, NIGHT.glow),
      ground: pair(DAY.nearBottom, NIGHT.nearBottom),
      water: pair(DAY.waterNear, NIGHT.waterNear),
    };
  }

  /** The light arriving along `r`, a unit direction in view space, y up. */
  env(r: V3): V3 {
    const { TSL } = this.#three;
    const u = this.u;
    const up = r.y;

    const sky = TSL.mix(u.middle, u.top, TSL.smoothstep(0.05, 0.85, up));
    const horizon = TSL.exp(up.div(0.12).pow(2).negate());
    const below = TSL.mix(u.ground, u.water, TSL.smoothstep(-0.1, -0.6, up));
    const c = TSL.select(up.greaterThan(0), sky, below).toVar();
    c.assign(TSL.mix(c, u.glow, horizon.mul(0.8)));

    // The aurora's band at night, green low and cyan above.
    const band = TSL.exp(up.sub(0.45).div(0.2).pow(2).negate()).mul(u.night).mul(u.aurora);
    const sway = TSL.sin(r.x.mul(5).add(u.time.mul(0.2))).mul(0.5).add(0.5);
    c.addAssign(TSL.mix(u.green, u.cyan, sway).mul(band).mul(0.9));

    // The sun, or the moon, small and sharp, with a soft surround.
    // Held under 1, so a direction a little longer than unit can't overflow the powers below.
    const toward = TSL.clamp(r.dot(u.sunDirection), 0, 1);
    c.addAssign(u.glow.mul(TSL.pow(toward, 400).mul(u.sunPeak).add(TSL.pow(toward, 12).mul(0.25))));
    return c;
  }

  /** A soap film's colour at `thickness`, the bands interference throws, in roughly a film's own order. */
  film(thickness: F): V3 {
    const { TSL } = this.#three;
    const phase = TSL.vec3(thickness).mul(TSL.vec3(1, 1.22, 1.5)).add(TSL.vec3(0, 0.12, 0.27));
    // Pastel, as the look's own bubbles are: the bands never reach black.
    return TSL.cos(phase.mul(Math.PI * 2)).mul(0.4).add(0.62);
  }

  update(f: Frame): void {
    const u = this.u;
    const n = f.night;
    const mix = (key: string) => this.#colours[key][0].clone().lerp(this.#colours[key][1], n);

    u.top.value.copy(mix("top"));
    u.middle.value.copy(mix("middle"));
    u.glow.value.copy(mix("glow"));
    u.ground.value.copy(mix("ground"));
    u.water.value.copy(mix("water"));
    u.night.value = n;
    u.aurora.value = f.aurora;
    u.time.value = f.elapsed;
    // Bright enough to bloom, not so bright one glint floods the picture.
    u.sunPeak.value = 2.2 - 1.5 * n;
    u.accent.value.copy(f.accent);
    u.accentLean.value = f.accentLean;
    u.green.value.set(AURORA.green[1]).lerp(f.accent, f.auroraLean);
    u.cyan.value.set(AURORA.cyan[1]).lerp(f.accent, f.auroraLean);
  }
}

function uniforms(three: Three) {
  const { TSL } = three;
  const colour = () => TSL.uniform(new three.Color());

  // The sun sits up and to the left of the picture's centre, and a little
  // behind the camera, so its glint lands on a bubble's upper left.
  const sun = new three.Vector3((SUN_UV.x - 0.5) * 2.2, 1.6, 0.9).normalize();
  return {
    top: colour(),
    middle: colour(),
    glow: colour(),
    ground: colour(),
    water: colour(),
    green: colour(),
    cyan: colour(),
    accent: colour(),
    accentLean: TSL.uniform(0.25),
    night: TSL.uniform(0),
    aurora: TSL.uniform(1),
    time: TSL.uniform(0),
    sunPeak: TSL.uniform(2.2),
    sunDirection: TSL.uniform(sun),
  };
}
