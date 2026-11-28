// Everything behind the bubbles, drawn as one picture in screen space: the
// sky's ramp with its horizon glow, the sun and its rays or the moon and its
// stars, drifting clouds, the aurora, the far and near hills with their
// glossy crests, and the water below them that mirrors it all, with glitter
// under the sun and rings spreading out on the beat.
//
// It's one function of a point on the picture, so the glass orbs call it
// again at the points their refraction bends toward, and the water calls the
// sky half of it at the mirrored point. Everything that moves comes in as a
// uniform, set once a frame from the CPU.

import type * as THREE from "three/webgpu";

import { horizonAt } from "./compose.ts";
import { AURORA, DAY, groundLean, leanHue, NIGHT, type Scheme } from "./palette.ts";
import type { Frame, Three } from "./types.ts";
import { WIDTH } from "./listen.ts";

type F = THREE.Node<"float">;
type V2 = THREE.Node<"vec2">;
type V3 = THREE.Node<"vec3">;
/** A colour uniform is its own node type, used wherever a vec3 is. */
type Colour = THREE.Node<"vec3"> | THREE.Node<"color">;

/** Rings on the water at once. A beat or a click starts one in the oldest's place. */
export const RINGS = 6;

/** Where the sun or the moon sits, as a point on the picture: near the top, a little left of centre. */
export const SUN_UV = { x: 0.42, y: 0.06 } as const;

export class Sky {
  /** The whole picture at a point, for the background and for the orbs' refraction. */
  readonly at: (uv: V2) => V3;
  /** Where a point on the picture reads the sky: the lean, the orbit's turn and its zoom. */
  readonly view: (uv: V2) => V2;
  readonly background: V3;

  #three: Three;
  #u: ReturnType<typeof uniforms>;
  #row: THREE.DataTexture;
  #rowBytes = new Uint8Array(WIDTH);
  #day: Record<keyof Scheme, THREE.Color[]>;
  #night: Record<keyof Scheme, THREE.Color[]>;
  #rings: { x: number; z: number; age: number; strength: number }[];
  #nextRing = 0;
  #drift = 0;
  #flow = 0;
  #scratch: { colour: THREE.Color; hsl: { h: number; s: number; l: number } };

  constructor(three: Three) {
    this.#three = three;
    this.#scratch = { colour: new three.Color(), hsl: { h: 0, s: 0, l: 0 } };
    const { TSL } = three;
    const u = (this.#u = uniforms(three));

    // The listener's row, one byte a point, filtered so the ribbons are smooth between points.
    this.#row = new three.DataTexture(this.#rowBytes, WIDTH, 1, three.RedFormat, three.UnsignedByteType);
    this.#row.magFilter = three.LinearFilter;
    this.#row.minFilter = three.LinearFilter;
    this.#row.needsUpdate = true;
    const row = TSL.texture(this.#row);

    const colours = (scheme: Scheme) =>
      Object.fromEntries(
        Object.entries(scheme).map(([key, value]) => [
          key,
          (Array.isArray(value) ? value : [value]).map((hex: string) => new three.Color(hex)),
        ]),
      ) as Record<keyof Scheme, THREE.Color[]>;
    this.#day = colours(DAY);
    this.#night = colours(NIGHT);
    this.#rings = Array.from({ length: RINGS }, () => ({ x: 0, z: 1, age: 9, strength: 0 }));

    // ── Noise ──

    const hash = (p: V2): F => TSL.fract(TSL.sin(p.dot(TSL.vec2(127.1, 311.7))).mul(43758.5453));
    const noise = (p: V2): F => {
      const i = TSL.floor(p);
      const f = TSL.fract(p);
      const w = f.mul(f).mul(TSL.float(3).sub(f.mul(2)));
      const a = hash(i);
      const b = hash(i.add(TSL.vec2(1, 0)));
      const c = hash(i.add(TSL.vec2(0, 1)));
      const d = hash(i.add(TSL.vec2(1, 1)));
      return TSL.mix(TSL.mix(a, b, w.x), TSL.mix(c, d, w.x), w.y);
    };
    const fbm = (p: V2, octaves: number): F => {
      let total: F = TSL.float(0);
      let amp = 0.5;
      let at: V2 = p;
      for (let o = 0; o < octaves; o++) {
        total = total.add(noise(at).mul(amp));
        at = at.mul(2.03).add(TSL.vec2(1.7, -0.9));
        amp *= 0.5;
      }
      return total.div(1 - 0.5 ** octaves);
    };

    // A piecewise ramp through the five sky stops.
    const ramp = (t: F): V3 => {
      const s = u.sky;
      const c01 = TSL.mix(s[0], s[1], TSL.clamp(t.div(0.38), 0, 1));
      const c12 = TSL.mix(c01, s[2], TSL.clamp(t.sub(0.38).div(0.3), 0, 1));
      const c23 = TSL.mix(c12, s[3], TSL.clamp(t.sub(0.68).div(0.16), 0, 1));
      return TSL.mix(c23, s[4], TSL.clamp(t.sub(0.84).div(0.16), 0, 1));
    };

    // ── The sky and the hills, everything above the water ──

    const above = (uv: V2, stars: F): V3 => {
      const aspect = u.aspect;
      const p = TSL.vec2(uv.x.sub(0.5).mul(aspect), uv.y);
      const t = TSL.clamp(uv.y.div(u.horizon), 0, 1);
      const c = ramp(t).toVar();

      // The horizon's band of light.
      const band = TSL.exp(t.sub(0.93).div(0.1).pow(2).negate()).mul(u.glowAmount);
      c.assign(TSL.mix(c, u.glow, band));

      // The sun's halo, or the moon's dimmer one.
      const sun = TSL.vec2(SUN_UV.x - 0.5, SUN_UV.y).mul(TSL.vec2(aspect, 1));
      const toSun = p.sub(sun);
      const r = toSun.length();
      const r2 = r.mul(r);
      const halo = TSL.exp(r2.div(-0.008)).mul(0.55).add(TSL.exp(r2.div(-0.08)).mul(0.25));
      c.addAssign(u.glow.mul(halo).mul(u.haloAmount));

      // Stars at night, on a grid in picture space so they're the same at any
      // size. The water's mirror leaves them out.
      {
        const grid = p.mul(150);
        const cell = TSL.floor(grid);
        const pick = hash(cell);
        const spot = hash(cell.add(17.3));
        const centre = TSL.vec2(spot, hash(cell.add(4.1))).mul(0.6).add(0.2);
        const dot = TSL.smoothstep(0.32, 0.0, TSL.fract(grid).sub(centre).length());
        const twinkle = TSL.sin(u.time.mul(pick.mul(3).add(1)).add(spot.mul(40))).mul(0.3).add(0.7)
          .add(u.high.mul(spot).mul(0.8));
        const lit = TSL.step(0.982, pick).mul(dot).mul(twinkle).mul(
          TSL.float(1).sub(TSL.smoothstep(0.35, 0.85, t)),
        );
        c.addAssign(TSL.vec3(0.85, 0.92, 1).mul(lit).mul(u.night).mul(stars).mul(1.4));
      }

      // Clouds: soft cumulus drifting along a band above the horizon, lit
      // from above where the density grows downward.
      const q = TSL.vec2(p.x.mul(1.1).add(u.drift), uv.y.mul(2.8));
      const octaves = 5;
      const field = fbm(q.mul(2.1), octaves);
      const fieldAbove = fbm(q.mul(2.1).add(TSL.vec2(0, -0.09)), octaves);
      const lane = TSL.smoothstep(0.42, 0.62, t).mul(TSL.float(1).sub(TSL.smoothstep(0.84, 0.97, t)))
        .add(TSL.smoothstep(0.1, 0.18, t).mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.28, t))).mul(0.35));
      const density = TSL.smoothstep(0.52, 0.74, field.add(lane.mul(0.22)).sub(0.12)).mul(u.cloudAmount);
      const light = TSL.smoothstep(-0.06, 0.1, field.sub(fieldAbove));
      c.assign(TSL.mix(c, TSL.mix(u.cloudShade, u.cloudLit, light), density));

      // The sun's disc over the clouds, or the moon's: a pale disc with
      // soft maria, its glow cooler.
      const disc = TSL.smoothstep(0.03, 0.022, r);
      c.assign(TSL.mix(c, TSL.vec3(1.6, 1.55, 1.4), disc.mul(u.sunDisc)));
      const moonLight = noise(toSun.mul(60)).mul(0.25).add(noise(toSun.mul(140)).mul(0.1));
      const moonDisc = TSL.smoothstep(0.034, 0.03, r);
      c.assign(TSL.mix(c, TSL.vec3(0.95, 0.97, 1).sub(moonLight), moonDisc.mul(u.night)));

      // Rays fanning down from the sun: two fans at different counts beating
      // against each other, as the look's own Aero Rays shader draws them,
      // dimmed where a cloud stands between them and the sun.
      const angle = TSL.atan(toSun.x, toSun.y);
      const fan = TSL.sin(angle.mul(7).add(u.time.mul(0.1))).mul(0.5).add(0.5)
        .mul(TSL.sin(angle.mul(17).sub(u.time.mul(0.15)).add(1.3)).mul(0.4).add(0.6));
      const rays = fan.mul(fan);
      const fall = TSL.exp(r.mul(-1.3)).mul(TSL.smoothstep(0.03, 0.2, r));
      const shade = TSL.float(1).sub(density.mul(0.7));
      c.addAssign(u.rayTint.mul(rays.mul(fall).mul(shade).mul(u.rays)));

      // The aurora: two curtains, each a ribbon whose lower edge rises as
      // high as the music at that point across is loud, with fine streaks,
      // brightest along the edge and fading up into the air.
      const curtain = (
        offset: number,
        height: number,
        lift: number,
        colours: Colour[],
        strength: F,
        speed: number,
      ) => {
        // Five taps across, so one loud note lifts a soft hill rather than a spike.
        const tap = (dx: number) => row.sample(TSL.vec2(TSL.clamp(uv.x.add(dx), 0, 1), 0.5)).r;
        const heard = tap(0).mul(0.3).add(tap(-0.025).add(tap(0.025)).mul(0.22)).add(
          tap(-0.055).add(tap(0.055)).mul(0.13),
        );
        const wave = TSL.sin(uv.x.mul(5.3).add(u.flow.mul(speed)).add(offset)).mul(0.035)
          .add(TSL.sin(uv.x.mul(13.1).sub(u.flow.mul(speed * 1.7)).add(offset * 2)).mul(0.012));
        const edge = TSL.float(height).sub(heard.mul(lift)).add(wave);
        const below = t.sub(edge).div(0.035);
        const upward = edge.sub(t).div(TSL.float(0.16).add(heard.mul(0.18)));
        const body = TSL.select(
          below.greaterThan(0),
          TSL.exp(below.mul(below).negate()),
          TSL.exp(upward.mul(upward).mul(-1.4)),
        );
        const streak = noise(TSL.vec2(uv.x.mul(110).add(offset * 10), t.mul(2).add(u.flow.mul(0.05)))).mul(
          0.5,
        ).add(0.5);
        const ends = TSL.smoothstep(0.0, 0.12, uv.x).mul(TSL.smoothstep(0.0, 0.12, TSL.float(1).sub(uv.x)));
        const along = TSL.clamp(edge.sub(t).div(0.32).add(0.12), 0, 1);
        const hue = TSL.mix(
          TSL.mix(colours[0], colours[1], TSL.clamp(along.mul(2), 0, 1)),
          colours[2],
          TSL.clamp(along.mul(2).sub(1), 0, 1),
        );
        return hue.mul(body.mul(streak).mul(ends).mul(heard.mul(0.6).add(0.4)).mul(strength));
      };
      const aurora = curtain(0.4, 0.44, 0.3, u.green, u.auroraA, 0.13)
        .add(curtain(2.1, 0.56, 0.22, u.cyan, u.auroraB, 0.09));
      c.addAssign(aurora.mul(TSL.float(1).sub(density.mul(0.6))));

      // The hills along the horizon, far then near, each crest a sum of
      // slow sines with a glossy film just under it.
      const hill = (base: number, waves: [number, number, number][], top: Colour, bottom: Colour, rim: F) => {
        let crest: F = TSL.float(0);
        for (const [a, f, phase] of waves) crest = crest.add(TSL.sin(p.x.mul(f).add(phase)).mul(a));
        const y = u.horizon.sub(base).sub(crest);
        const depth = TSL.clamp(uv.y.sub(y).div(u.horizon.sub(y).add(0.002)), 0, 1);
        const colour = TSL.mix(top, bottom, TSL.pow(depth, 0.8)).toVar();
        const film = TSL.exp(uv.y.sub(y).sub(0.006).div(0.0055).pow(2).negate());
        const sheen = TSL.exp(uv.y.sub(y).sub(0.03).div(0.022).pow(2).negate()).mul(0.35);
        colour.assign(TSL.mix(colour, u.rim, TSL.clamp(film.mul(rim).add(sheen.mul(rim)), 0, 0.9)));
        return { colour, cover: TSL.smoothstep(y.sub(0.0015), y.add(0.0015), uv.y) };
      };
      const far = hill(
        0.075,
        [[0.034, 4.4, 2.4], [0.014, 9.1, 0.4], [0.004, 19, 1]],
        u.farTop,
        u.farBottom,
        u.rimFar,
      );
      c.assign(TSL.mix(c, far.colour, far.cover));
      const near = hill(
        0.046,
        [[0.028, 3.1, 0.2], [0.012, 6.6, 1.2], [0.003, 14, 2.1]],
        u.nearTop,
        u.nearBottom,
        u.rimNear,
      );
      c.assign(TSL.mix(c, near.colour, near.cover));

      return c;
    };

    // ── The water ──

    const whole = TSL.Fn(([uvIn]: [V2]) => {
      const uv = uvIn;
      const aspect = u.aspect;
      const depth = uv.y.sub(u.horizon);
      const wet = depth.greaterThan(0);

      // The water plane: farther the nearer the horizon, so a ring drawn
      // there is an ellipse that flattens toward it.
      const z = TSL.float(0.07).div(depth.max(0).add(0.006));
      const x = uv.x.sub(0.5).mul(aspect).mul(z);
      const swell = u.bass.mul(1.2).add(0.35);

      // The hand: where the pointer is on the water's plane, and how near
      // this point is to it there, so its light lies flat on the water and
      // shrinks toward the horizon.
      const handDepth = u.hand.y.sub(u.horizon).max(0.004);
      const handZ = TSL.float(0.07).div(handDepth.add(0.006));
      const handX = u.hand.x.sub(0.5).mul(aspect).mul(handZ);
      const handOff = TSL.vec2(x.sub(handX), z.sub(handZ).mul(0.55));
      const under = TSL.exp(handOff.dot(handOff).div(-0.012)).mul(u.hand.z).mul(
        TSL.step(u.horizon, u.hand.y),
      );

      // Waves: slow noise along the water, stretched across it. A stirring
      // drag wakes them under the pointer.
      const wavesAt = TSL.vec2(x.mul(1.8), z.mul(5).sub(u.time.mul(0.6)));
      const wx = noise(wavesAt).sub(0.5).add(noise(wavesAt.mul(2.3).add(5)).sub(0.5).mul(0.5));
      const wz = noise(wavesAt.add(TSL.vec2(3.7, 1.3))).sub(0.5);
      const bend = TSL.vec2(wx, wz).mul(swell.add(under.mul(u.hand.w).mul(3))).mul(0.018).toVar();
      const ringLight = TSL.float(0).toVar();

      for (let i = 0; i < RINGS; i++) {
        const ring = u.rings[i];
        const off = TSL.vec2(x.sub(ring.x), z.sub(ring.y));
        const d = off.length().sub(ring.z);
        const lobe = TSL.exp(d.div(0.12).pow(2).negate()).mul(ring.w);
        bend.addAssign(off.normalize().mul(TSL.sin(d.mul(55)).mul(lobe).mul(0.035)));

        // A bright crest with a fainter one trailing inside it.
        const crest = TSL.exp(d.div(0.022).pow(2).negate()).add(
          TSL.exp(d.add(0.07).div(0.02).pow(2).negate()).mul(0.45),
        );
        ringLight.addAssign(crest.mul(ring.w));
      }

      // The sky is drawn once a pixel: above the horizon at the pixel, and
      // on the water at the point as far over the horizon as this one is
      // under it, bent by the waves, which is what the water mirrors.
      const mirrored = TSL.vec2(uv.x.add(bend.x), u.horizon.sub(depth.mul(0.85)).sub(bend.y.abs()));
      const seen = above(TSL.select(wet, mirrored, uv), TSL.select(wet, TSL.float(0), TSL.float(1)));

      const fresnel = TSL.mix(0.85, 0.3, TSL.smoothstep(0, 0.3, depth));
      const body = TSL.mix(u.waterFar, u.waterNear, TSL.smoothstep(0, 0.36, depth));
      const water = TSL.mix(body, seen, fresnel).toVar();

      // Glitter on the waves under the sun, twinkling with the highs, the
      // rings' bright crests, and a fine line where the water meets the land.
      const sunX = TSL.float(SUN_UV.x - 0.5).mul(aspect);
      const path = TSL.exp(uv.x.sub(0.5).mul(aspect).sub(sunX).div(depth.mul(0.9).add(0.05)).pow(2).negate());
      // Each glint a short dash on a fine grid in picture space, squeezed
      // toward the horizon, lit in turn as the waves move.
      const grid = TSL.vec2(uv.x.mul(aspect).mul(110), uv.y.mul(900).div(depth.mul(4).add(0.4))).add(
        bend.mul(300),
      );
      const cell = TSL.floor(grid);
      const dash = TSL.smoothstep(0.5, 0.1, TSL.fract(grid).sub(0.5).mul(TSL.vec2(1, 2.5)).length());
      const sparkle = TSL.step(0.95, hash(cell.add(TSL.floor(u.time.mul(5))))).mul(dash).mul(path)
        .mul(u.high.mul(0.7).add(0.25)).mul(u.glitter);
      water.addAssign(u.glow.mul(sparkle).add(u.glow.mul(ringLight).mul(0.55)));
      water.addAssign(u.glow.mul(TSL.exp(depth.div(0.0025).pow(2).negate()).mul(0.35)));

      // The pointer's soft light on the water under it, brighter by night.
      water.addAssign(u.glow.mul(under).mul(u.handLight));

      const c = TSL.select(wet, water, seen).toVar();

      // Over the sky, a faint halo round the pointer instead.
      const toHand = TSL.vec2(uv.x.sub(u.hand.x).mul(aspect), uv.y.sub(u.hand.y));
      const halo = TSL.exp(toHand.dot(toHand).div(-0.006)).mul(u.hand.z).mul(TSL.step(u.hand.y, u.horizon));
      c.addAssign(u.glow.mul(halo).mul(u.handLight).mul(TSL.select(wet, TSL.float(0), TSL.float(0.45))));
      return c;
    });

    this.at = (uv: V2) => whole(uv) as V3;
    this.view = (uv: V2) => uv.sub(0.5).mul(u.zoom).add(0.5).add(u.lean);

    // The picture as the camera looks at it: the lean, the orbit's turn and
    // its zoom move the point the sky is read at. The edges are the
    // picture's own, so they stay put however the view moves.
    const screen = TSL.screenUV;
    const seen = this.at(this.view(screen));

    // Toward the edges: the stage colour when rox names one, so the picture
    // sits in its pane without a hard box, then a soft vignette.
    const edge = TSL.min(
      TSL.min(screen.x, TSL.float(1).sub(screen.x)).mul(u.aspect),
      TSL.min(screen.y, TSL.float(1).sub(screen.y)),
    );
    const framed = TSL.mix(seen, u.stage, TSL.float(1).sub(TSL.smoothstep(0, 0.06, edge)).mul(u.stageAmount));
    this.background = framed.mul(TSL.float(1).sub(screen.sub(0.5).length().pow(2).mul(0.25)));
  }

  /** Where a point on the picture reads the sky, as the background shader works it out. */
  seen(x: number, y: number): { x: number; y: number } {
    const u = this.#u;
    return {
      x: (x - 0.5) * u.zoom.value + 0.5 + u.lean.value.x,
      y: (y - 0.5) * u.zoom.value + 0.5 + u.lean.value.y,
    };
  }

  /** Whether a point on the picture is on the water. */
  wet(x: number, y: number): boolean {
    return this.seen(x, y).y > this.#u.horizon.value + 0.004;
  }

  /** Starts a ring on the water under a point on the picture, as a click does. */
  ringAt(x: number, y: number, strength: number): void {
    const at = this.seen(x, y);
    const depth = Math.max(at.y - this.#u.horizon.value, 0.004);
    this.#place(at.x, depth, strength);
  }

  /** Starts a ring on the water, at `x` across the picture and `near` 0 at the horizon to 1 at the bottom. */
  ring(x: number, near: number, strength: number): void {
    this.#place(x, 0.04 + near * 0.3, strength);
  }

  #place(x: number, depth: number, strength: number): void {
    const ring = this.#rings[this.#nextRing++ % RINGS];
    ring.z = 0.07 / (depth + 0.006);
    ring.x = (x - 0.5) * this.#u.aspect.value * ring.z;
    ring.age = 0;
    ring.strength = strength;
  }

  update(f: Frame): void {
    const u = this.#u;
    const n = f.night;

    u.aspect.value = f.aspect;
    u.horizon.value = horizonAt(f.aspect);
    u.time.value = f.elapsed;
    u.bass.value = f.bass;
    u.high.value = f.high;
    u.night.value = n;
    // The orbit turns the 3D scene round its middle; the sky, drawn flat,
    // slides the same way a little, as a far background does.
    u.lean.value.set(f.lean.x * 0.012 - f.view.yaw * 0.12, f.lean.y * 0.008 - f.view.pitch * 0.18);
    u.zoom.value = 1 + (f.view.zoom - 1) * 0.35;
    u.hand.value.set(f.hand.x, f.hand.y, f.hand.amount, f.hand.stir);
    u.handLight.value = 0.22 + 0.33 * n;

    // The clouds drift on their own, a little faster with the mids; the
    // aurora's waves flow with the mids too.
    this.#drift += f.dt * (0.006 + f.mid * 0.01);
    this.#flow += f.dt * (0.6 + f.mid * 1.4);
    u.drift.value = this.#drift;
    u.flow.value = this.#flow;

    // Day and night: every colour between the two schemes.
    const mix = (key: keyof Scheme, i = 0) => this.#day[key][i].clone().lerp(this.#night[key][i], n);
    for (let i = 0; i < 5; i++) u.sky[i].value.copy(mix("sky", i));
    for (
      const key of [
        "glow",
        "cloudLit",
        "cloudShade",
        "farTop",
        "farBottom",
        "nearTop",
        "nearBottom",
        "rim",
      ] as const
    ) {
      u[key].value.copy(mix(key));
    }
    u.waterFar.value.copy(mix("waterFar"));
    u.waterNear.value.copy(mix("waterNear"));

    // Toward the window's hue: most of the night sky, the haze low over the
    // day's horizon, a little of the water. Capped in GROUND_LEAN.
    const toGround = groundLean(f.groundWeight, n);
    const toward = (colour: THREE.Color, amount: number) =>
      leanHue(colour, f.groundHue, amount, this.#scratch);
    for (let i = 0; i < 5; i++) toward(u.sky[i].value, i < 3 ? toGround.upper : toGround.lower);
    toward(u.glow.value, toGround.lower * 0.6);
    toward(u.cloudShade.value, toGround.water);
    toward(u.waterFar.value, toGround.water);
    toward(u.waterNear.value, toGround.water);

    u.glowAmount.value = 0.75 - 0.2 * n;
    u.haloAmount.value = 1 - 0.7 * n;
    u.sunDisc.value = 1 - n;
    u.cloudAmount.value = 0.95 - 0.4 * n;
    u.rimFar.value = 0.45 - 0.25 * n;
    u.rimNear.value = 0.55 - 0.3 * n;
    u.glitter.value = 1 - 0.55 * n;

    // The level lifts the sun's rays; at night they thin to a cool haze.
    u.rays.value = (0.06 + f.level * 0.22 + f.beat * 0.05) * (1 - 0.75 * n);
    u.rayTint.value.setRGB(1, 0.98, 0.9).lerp(new this.#three.Color(0.55, 0.85, 1), n);

    // The aurora: light in the day, strong at night, a touch brighter with
    // the mids, and as much of it as the Aurora setting shows.
    u.auroraA.value = (0.95 + 0.25 * n) * (0.85 + f.mid * 0.4) * f.aurora;
    u.auroraB.value = (0.75 + 0.25 * n) * (0.85 + f.mid * 0.4) * f.aurora;
    const lean = (target: THREE.Color[], from: readonly string[]) =>
      target.forEach((c, i) => c.set(from[i]).lerp(f.accent, f.auroraLean));
    lean(u.green.map((g) => g.value), AURORA.green);
    lean(u.cyan.map((g) => g.value), AURORA.cyan);

    if (f.stage !== null) u.stage.value.copy(f.stage);
    u.stageAmount.value += ((f.stage !== null ? 1 : 0) - u.stageAmount.value) * Math.min(f.dt * 3, 1);

    // The rings spread and fade.
    this.#rings.forEach((ring, i) => {
      ring.age += f.dt;
      const r = u.rings[i].value;
      r.set(ring.x, ring.z, 0.02 + ring.age * 0.32, ring.strength * Math.exp(-ring.age * 0.75));
    });

    // The listener's row into its texture.
    for (let i = 0; i < WIDTH; i++) this.#rowBytes[i] = Math.round(f.listener.row[i] * 255);
    this.#row.needsUpdate = true;
  }
}

function uniforms(three: Three) {
  const { TSL } = three;
  const colour = () => TSL.uniform(new three.Color());
  return {
    aspect: TSL.uniform(16 / 9),
    horizon: TSL.uniform(0.66),
    time: TSL.uniform(0),
    bass: TSL.uniform(0),
    high: TSL.uniform(0),
    night: TSL.uniform(0),
    drift: TSL.uniform(0),
    flow: TSL.uniform(0),
    lean: TSL.uniform(new three.Vector2()),
    zoom: TSL.uniform(1),
    /** The pointer on the picture as the sky reads it, how much it shows, and how hard a drag stirs. */
    hand: TSL.uniform(new three.Vector4(0.5, 0.5, 0, 0)),
    handLight: TSL.uniform(0.22),
    sky: [colour(), colour(), colour(), colour(), colour()],
    glow: colour(),
    cloudLit: colour(),
    cloudShade: colour(),
    farTop: colour(),
    farBottom: colour(),
    nearTop: colour(),
    nearBottom: colour(),
    rim: colour(),
    waterFar: colour(),
    waterNear: colour(),
    rayTint: colour(),
    stage: colour(),
    green: [colour(), colour(), colour()],
    cyan: [colour(), colour(), colour()],
    glowAmount: TSL.uniform(0.75),
    haloAmount: TSL.uniform(1),
    sunDisc: TSL.uniform(1),
    cloudAmount: TSL.uniform(0.95),
    rimFar: TSL.uniform(0.45),
    rimNear: TSL.uniform(0.55),
    glitter: TSL.uniform(1),
    rays: TSL.uniform(0.06),
    auroraA: TSL.uniform(0.3),
    auroraB: TSL.uniform(0.24),
    stageAmount: TSL.uniform(0),
    rings: Array.from({ length: RINGS }, () => TSL.uniform(new three.Vector4(0, 1, 0, 0))),
  };
}
