// A few glass orbs, solid balls of glass among the bubbles. Each one is a
// lens: what's behind it shows through upside down and magnified, so the
// shader asks the sky for the picture at the point the refraction bends
// toward, rather than drawing the scene twice. On top go the world mirrored
// at the rim, the sun's glint, a soft window, the bright caustic a ball of
// glass focuses on its far side, and a faint film. The bass swells the
// largest, and they drift slowly whatever plays.

import type * as THREE from "three/webgpu";

import { orbReachAt, orbScaleAt } from "./compose.ts";
import type { Glass } from "./glass.ts";
import type { Sky } from "./sky.ts";
import type { Frame, Three } from "./types.ts";

/** Each orb's place, as fractions of the picture's half width and height at its depth, its depth and its size. */
const ORBS = [
  { x: -0.55, y: -0.32, z: -0.5, radius: 1.05, drift: 0.11 },
  { x: 0.62, y: 0.18, z: -3.5, radius: 0.85, drift: 0.08 },
  { x: 0.08, y: 0.5, z: 1.5, radius: 0.42, drift: 0.14 },
];

export class Orbs {
  readonly objects: THREE.Mesh[];
  #camera: THREE.PerspectiveCamera;
  #radii: THREE.UniformNode<"vec2", THREE.Vector2>[];

  constructor(three: Three, camera: THREE.PerspectiveCamera, glass: Glass, sky: Sky) {
    const { TSL } = three;
    this.#camera = camera;
    const geometry = new three.SphereGeometry(1, 64, 40);
    const g = glass.u;

    this.#radii = ORBS.map(() => TSL.uniform(new three.Vector2(0.1, 0.1)));
    this.objects = ORBS.map((_, i) => {
      const radius = this.#radii[i];
      const material = new three.MeshBasicNodeMaterial();

      material.colorNode = TSL.Fn(() => {
        const n = TSL.normalView;
        const facing = TSL.max(n.z, 0);
        const q = n.xy;

        // Through the ball: the picture behind, turned over and magnified,
        // a little more at the rim, as a ball lens bends it.
        // The picture's y runs down and the normal's up, hence the turn.
        const onPicture = TSL.vec2(q.x, q.y.negate());
        const bend = onPicture.mul(radius).mul(TSL.float(1.7).add(TSL.float(1).sub(facing).mul(0.6)));
        const through = sky.at(sky.view(TSL.screenUV).sub(bend)).mul(TSL.vec3(0.92, 1, 1.02));

        // The rim: the world mirrored, a dark line where the glass turns
        // edge on, and a film's colour, lightly.
        const fresnel = TSL.pow(TSL.float(1).sub(facing), 3);
        const reflected = TSL.vec3(
          q.x.mul(facing).mul(2),
          q.y.mul(facing).mul(2),
          facing.mul(facing).mul(2).sub(1),
        );
        const edge = TSL.smoothstep(0.15, 0.0, facing);
        const film = glass.film(TSL.float(1).sub(facing).mul(1.3).add(g.time.mul(0.03)));

        // Light: the sun's sharp glint up and to the left, a soft window
        // there too, and the caustic low on the far side.
        const sun = TSL.pow(TSL.max(reflected.dot(g.sunDirection), 0), 260).mul(g.sunPeak);
        const window = q.sub(TSL.vec2(-0.34, 0.42)).div(TSL.vec2(0.3, 0.2));
        const soft = TSL.exp(window.dot(window).negate()).mul(0.6);
        const arc = TSL.exp(TSL.float(1).sub(facing).sub(0.82).div(0.06).pow(2).negate())
          .mul(TSL.smoothstep(-0.1, 0.7, q.y.sub(q.x.mul(0.4)))).mul(0.55);
        const focus = q.sub(TSL.vec2(0.32, -0.5)).div(TSL.vec2(0.32, 0.18));
        const caustic = TSL.exp(focus.dot(focus).negate()).mul(TSL.float(0.6).sub(g.night.mul(0.3)));

        const glassColour = TSL.mix(through, glass.env(reflected), fresnel.mul(0.75))
          .add(film.mul(fresnel).mul(0.25))
          .add(g.glow.mul(caustic))
          .add(TSL.vec3(1, 1, 1).mul(sun.add(soft).add(arc)));
        // At night the glass keeps more of its light, or it reads as a hole.
        const lift = glass.env(TSL.vec3(q.x, q.y.add(0.5), facing).normalize()).mul(g.night).mul(0.18);
        return TSL.mix(
          glassColour.add(lift),
          TSL.vec3(0.02, 0.1, 0.2),
          edge.mul(TSL.float(0.45).sub(g.night.mul(0.25))),
        );
      })();

      const mesh = new three.Mesh(geometry, material);
      mesh.frustumCulled = false;
      return mesh;
    });
  }

  update(f: Frame): void {
    const camera = this.#camera;
    const tan = Math.tan(((camera.fov / 2) * Math.PI) / 180);

    ORBS.forEach((orb, i) => {
      const mesh = this.objects[i];
      const h = tan * (10 - orb.z);
      const w = h * camera.aspect;

      // A tall narrow picture pulls them in toward the middle.
      const reach = orbReachAt(camera.aspect);
      const bob = Math.sin(f.elapsed * orb.drift * 3 + i * 2.1);
      mesh.position.set(
        orb.x * w * reach + Math.sin(f.elapsed * orb.drift + i) * 0.25,
        orb.y * h + bob * 0.18,
        orb.z,
      );

      const swell = i === 0 ? 1 + f.bass * 0.09 + f.beat * 0.03 : 1 + f.bass * 0.03;
      const radius = orb.radius * swell * orbScaleAt(camera.aspect);
      mesh.scale.setScalar(radius);

      // How big it shows, in picture units across and down, for the lens.
      const across = radius / (h * 2);
      this.#radii[i].value.set(across / camera.aspect, across);
    });
  }
}
