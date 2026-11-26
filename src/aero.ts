// Aero: the renderer for rox's Frutiger Aero look. A bright sky over glossy
// hills and a lake, soap bubbles and glass orbs drifting up through it, an
// aurora that is the music's spectrum, sun rays, glints and dust. Calm and
// alive with nothing playing, and at night the same scene under the moon.

import type { Manifest, Rox, Three, Visual, VisualScene } from "../vendor/rox-three/src/visual.ts";
import { Bubbles } from "./bubbles.ts";
import { Flare } from "./flare.ts";
import { Glass } from "./glass.ts";
import { Listener } from "./listen.ts";
import { Motes } from "./motes.ts";
import { Orbs } from "./orbs.ts";
import { ACCENT_LEAN, easeTheme, smooth } from "./palette.ts";
import { Quality } from "./quality.ts";
import { Sky } from "./sky.ts";
import type { Frame } from "./types.ts";

export const manifest: Manifest = {
  label: "Aero",
  description:
    "Soap bubbles and glass orbs drifting over a bright lake, under an aurora that is the music's spectrum. Made for the Aero look, and at night it turns to moonlight.",
  spectrum: true,
};

/** The parts the scene can be built without, for measuring what each costs. */
export type Part = "orbs" | "bubbles" | "motes" | "flare" | "bloom";

/** The scene, with every part but the ones in `without`. The package draws all of them. */
export function makeAero(without: readonly Part[] = []): Visual {
  return (three, rox) => build(three, rox, new Set(without));
}

function build(three: Three, rox: Rox, without: Set<Part>): VisualScene {
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(40, rox.width / rox.height, 0.1, 100);
  camera.position.set(0, 0, 10);

  const listener = new Listener();
  const quality = new Quality();
  const sky = new Sky(three);
  scene.backgroundNode = sky.background;

  const glass = new Glass(three);
  const orbs = new Orbs(three, camera, glass, sky);
  const bubbles = new Bubbles(three, camera, glass);
  const motes = new Motes(three, camera);
  const flare = new Flare(three);
  if (!without.has("orbs")) scene.add(...orbs.objects);
  if (!without.has("motes")) scene.add(motes.object);
  if (!without.has("bubbles")) scene.add(bubbles.object);
  if (!without.has("flare")) scene.add(flare.object);

  // A popped bubble bursts into sparks.
  bubbles.onPop = (x, y, z, radius) => motes.burst(x, y, z, radius);

  const accent = new three.Color();
  let nightTarget = rox.palette.dark ? 1 : 0;
  let night = nightTarget;
  const lean = { x: 0, y: 0 };
  let restRing = 2;

  const frame: Frame = {
    dt: 0,
    elapsed: 0,
    aspect: rox.width / rox.height,
    night: 0,
    bass: 0,
    mid: 0,
    high: 0,
    level: 0,
    beat: 0,
    hit: false,
    playing: false,
    listener,
    accent,
    accentLean: ACCENT_LEAN,
    stage: null,
    lean,
    quality: 0,
  };

  return {
    scene,
    camera,
    bloom: without.has("bloom") ? undefined : { strength: 0.35, radius: 0.55, threshold: 0.9 },
    toneMapping: three.NeutralToneMapping,
    exposure: 1,
    update(dt) {
      // Day or night follows the theme, over a second and a half.
      nightTarget = rox.palette.dark ? 1 : 0;
      night = easeTheme(night, nightTarget, dt);

      // The aurora and the film lean toward the cover's colour under song
      // theming, or the theme's accent.
      accent.copy(rox.palette.artPrimary ?? rox.palette.accent);

      const pointer = rox.pointer;
      const toward = pointer ? { x: pointer.x * 2 - 1, y: pointer.y * 2 - 1 } : { x: 0, y: 0 };
      lean.x += (toward.x - lean.x) * Math.min(dt * 1.5, 1);
      lean.y += (toward.y - lean.y) * Math.min(dt * 1.5, 1);

      listener.update(rox.spectrum?.log ?? null, rox.playing, dt, rox.elapsed);

      Object.assign(frame, {
        dt,
        elapsed: rox.elapsed,
        aspect: rox.width / rox.height,
        night: smooth(night),
        bass: rox.bass,
        mid: rox.mid,
        high: rox.high,
        level: rox.level,
        beat: rox.beat,
        hit: rox.hit,
        playing: rox.playing,
        stage: rox.palette.stage,
        quality: quality.observe(dt),
      });

      // A beat rings the water, somewhere new each time; at rest a soft
      // ring now and then keeps it alive.
      restRing -= dt;
      if ((rox.hit && rox.beat > 0.3) || (!rox.playing && restRing < 0)) {
        sky.ring(
          0.15 + Math.random() * 0.7,
          0.2 + Math.random() * 0.6,
          rox.playing ? 0.5 + rox.beat * 0.5 : 0.35,
        );
        restRing = 4 + Math.random() * 4;
      }

      sky.update(frame);
      glass.update(frame);
      orbs.update(frame);
      bubbles.update(frame, rox.pointer);
      motes.update(frame, bubbles);
      flare.update(frame);

      camera.position.x = lean.x * 0.6;
      camera.position.y = -lean.y * 0.35;
      camera.lookAt(0, 0, 0);
    },
  };
}

export default makeAero();
