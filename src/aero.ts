// Aero: the renderer for rox's Frutiger Aero look. A bright sky over glossy
// hills and a lake, soap bubbles and glass orbs drifting up through it, an
// aurora that is the music's spectrum, sun rays, glints and dust. Calm and
// alive with nothing playing, and at night the same scene under the moon.

import type {
  Manifest,
  Rox,
  SettingsOf,
  Three,
  Visual,
  VisualScene,
} from "../vendor/rox-three/src/visual.ts";
import { Bubbles } from "./bubbles.ts";
import { fovAt } from "./compose.ts";
import { Flare } from "./flare.ts";
import { Glass } from "./glass.ts";
import { Listener } from "./listen.ts";
import { Motes } from "./motes.ts";
import { Orbs } from "./orbs.ts";
import { ACCENT_LEAN, auroraLean, easeTheme, smooth } from "./palette.ts";
import { Quality } from "./quality.ts";
import { Sky } from "./sky.ts";
import type { Frame } from "./types.ts";

export const manifest = {
  label: "Aero",
  description:
    "Soap bubbles and glass orbs drifting over a bright lake, under an aurora that is the music's spectrum. Made for the Aero look, and at night it turns to moonlight.",
  spectrum: true,
  settings: [
    {
      key: "time",
      type: "enum",
      title: "Time of Day",
      choices: [
        { value: "theme", label: "Follow the Theme" },
        { value: "day", label: "Day" },
        { value: "night", label: "Night" },
      ],
      default: "theme",
    },
    {
      key: "bubbles",
      type: "enum",
      title: "Bubbles",
      choices: [
        { value: "few", label: "Few" },
        { value: "some", label: "Some" },
        { value: "many", label: "Many" },
      ],
      default: "some",
    },
    { key: "lively", type: "number", title: "Calm to Lively", min: 0, max: 100, step: 5, default: 50 },
    {
      key: "aurora",
      type: "enum",
      title: "Aurora",
      choices: [
        { value: "always", label: "Always" },
        { value: "night", label: "At Night" },
        { value: "off", label: "Off" },
      ],
      default: "always",
    },
  ],
} as const satisfies Manifest;

export type Settings = SettingsOf<typeof manifest>;

/** The Bubbles setting, against the scene's own count. */
export const BUBBLES = { few: 0.45, some: 1, many: 1.6 } as const;

/**
 * The Calm to Lively setting, 0 to 100, as a gain on everything the music
 * moves: 50 is the scene as it was made, 0 a quarter of it, 100 nearly twice.
 */
export function responseAt(lively: number): number {
  return 0.25 + 1.5 * (lively / 100);
}

/** How fast a changed setting eases in, per second of the distance left. */
const SETTING_EASE = 1.2;

/** The parts the scene can be built without, for measuring what each costs. */
export type Part = "orbs" | "bubbles" | "motes" | "flare" | "bloom";

/** The scene, with every part but the ones in `without`. The package draws all of them. */
export function makeAero(without: readonly Part[] = []): Visual<Settings> {
  return (three, rox) => build(three, rox, new Set(without));
}

function build(three: Three, rox: Rox<Settings>, without: Set<Part>): VisualScene<Settings> {
  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(fovAt(rox.width / rox.height), rox.width / rox.height, 0.1, 100);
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
  const hsl = { h: 0, s: 0, l: 0 };
  const nightFor = () =>
    rox.settings.time === "day" ? 0 : rox.settings.time === "night" ? 1 : rox.palette.dark ? 1 : 0;
  let night = nightFor();

  // The settings as shown, each easing toward what the user picked.
  const auroraFor = (n: number) =>
    rox.settings.aurora === "always" ? 1 : rox.settings.aurora === "night" ? n : 0;
  let response = responseAt(rox.settings.lively);
  let auroraShown = auroraFor(smooth(night));
  let bubblesShown: number = BUBBLES[rox.settings.bubbles];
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
    auroraLean: 0,
    aurora: auroraShown,
    bubbles: bubblesShown,
    response,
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
    resize() {
      camera.fov = fovAt(rox.width / rox.height);
      camera.updateProjectionMatrix();
    },
    update(dt) {
      // Day or night follows the theme or the Time of Day setting, over a
      // second and a half either way.
      night = easeTheme(night, nightFor(), dt);

      // Every setting eases in, so moving one on screen never jumps.
      const ease = Math.min(dt * SETTING_EASE, 1);
      response += (responseAt(rox.settings.lively) - response) * ease;
      auroraShown += (auroraFor(smooth(night)) - auroraShown) * ease;
      bubblesShown += (BUBBLES[rox.settings.bubbles] - bubblesShown) * ease;

      // The aurora and the film lean toward the cover's colour under song
      // theming, or the theme's accent. The aurora takes only a cool one.
      accent.copy(rox.palette.artPrimary ?? rox.palette.accent);
      accent.getHSL(hsl);

      const pointer = rox.pointer;
      const toward = pointer ? { x: pointer.x * 2 - 1, y: pointer.y * 2 - 1 } : { x: 0, y: 0 };
      lean.x += (toward.x - lean.x) * Math.min(dt * 1.5, 1);
      lean.y += (toward.y - lean.y) * Math.min(dt * 1.5, 1);

      listener.update(rox.spectrum?.log ?? null, rox.playing, dt, rox.elapsed, response);

      // The music as the scene answers it: calmer or livelier by the setting.
      const answer = (v: number) => Math.min(v * response, 1);
      const beat = answer(rox.beat);

      Object.assign(frame, {
        dt,
        elapsed: rox.elapsed,
        aspect: rox.width / rox.height,
        night: smooth(night),
        bass: answer(rox.bass),
        mid: answer(rox.mid),
        high: answer(rox.high),
        level: answer(rox.level),
        beat,
        hit: rox.hit,
        playing: rox.playing,
        auroraLean: auroraLean(hsl.h * 360, hsl.s),
        aurora: auroraShown,
        bubbles: bubblesShown,
        response,
        stage: rox.palette.stage,
        quality: quality.observe(dt),
      });

      // A beat rings the water, somewhere new each time; at rest a soft
      // ring now and then keeps it alive.
      restRing -= dt;
      if ((rox.hit && beat > 0.3) || (!rox.playing && restRing < 0)) {
        sky.ring(
          0.15 + Math.random() * 0.7,
          0.2 + Math.random() * 0.6,
          rox.playing ? 0.5 + beat * 0.5 : 0.35,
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
