// Aero: the renderer for rox's Frutiger Aero look. A bright sky over glossy
// hills and a lake, soap bubbles and glass orbs drifting up through it, an
// aurora that is the music's spectrum, sun rays, glints and dust. Calm and
// alive with nothing playing, and at night the same scene under the moon.

import type * as THREE from "three/webgpu";

import type {
  Manifest,
  Rox,
  SettingsOf,
  Three,
  Visual,
  VisualScene,
} from "../../vendor/rox-three/src/visual.ts";
import { Orbit } from "../../vendor/rox-three/src/orbit.ts";
import { Bubbles, type Touch } from "./bubbles.ts";
import { fovAt } from "./compose.ts";
import { Flare } from "./flare.ts";
import { Glass } from "./glass.ts";
import { Listener } from "./listen.ts";
import { Motes } from "./motes.ts";
import { Orbs } from "./orbs.ts";
import { ACCENT_LEAN, auroraLean, easeTheme, groundWeight, smooth } from "./palette.ts";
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
  previews: [
    {
      file: "../previews/night.webp",
      caption: "Night: moonlight on the lake, and the aurora drawing the spectrum",
      theme: "dark",
      shot: { at: 9.3, palette: "aero-night" },
    },
    {
      file: "../previews/day.webp",
      caption: "Day: soap bubbles and glass orbs drifting over the lake",
      theme: "light",
      shot: { at: 9.3, palette: "aero-day" },
    },
    {
      file: "../previews/ring.webp",
      caption: "A click on the water sends a ring out, lit like the beat's",
      theme: "dark",
      shot: { at: 1.7, palette: "dark", pointer: "click@0.9=0.55,0.86" },
    },
    {
      file: "../previews/tall.webp",
      caption: "In a tall panel the horizon drops and the sky opens up",
      theme: "light",
      shot: { at: 9.3, palette: "aero-day", size: "720x1080" },
    },
    {
      file: "../previews/light.webp",
      caption: "Following rox's light theme",
      theme: "light",
      shot: { at: 12.1, palette: "light" },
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

/**
 * How far a middle or right drag may turn the view, and scroll move it: a
 * little, since the look shows Aero in a small tilted pane where a wide
 * swing would feel like a game, and since the sky is drawn flat, so the 3D
 * scene can't turn far from it before the two part. Let go, it eases back.
 */
export const VIEW = { yaw: 0.12, pitch: 0.06, zoom: [0.9, 1.1], speed: 0.8, settle: 1.6 } as const;

/** Seconds for the pointer's light to come in when it arrives, and to go when it leaves. */
const HAND_IN = 0.25;
const HAND_OUT = 0.6;
/** A drag over the water leaves a faint ring behind it this often, in seconds. */
const TRAIL_EVERY = 0.22;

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

  const orbit = new Orbit(camera, { ...VIEW, zoom: [...VIEW.zoom] });

  const accent = new three.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  const groundHsl = { h: 0, s: 0, l: 0 };
  const rgb = { r: 0, g: 0, b: 0 };

  // Following the theme, the scene turns with rox's own fade, read from the
  // host's eased palette. Held to day or night, it turns at its own pace.
  const following = () => rox.settings.time === "theme";
  const nightFor = () =>
    rox.settings.time === "day" ? 0 : rox.settings.time === "night" ? 1 : rox.palette.darkness;
  let night = nightFor();
  let darknessWas = rox.palette.darkness;

  const hand = { x: 0.5, y: 0.5, amount: 0, stir: 0 };
  const touch: Touch = { at: null, stir: null };
  let pressPopped = false;
  let trail = 0;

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
    groundHue: { h: 0, s: 0 },
    groundWeight: 0,
    view: { yaw: 0, pitch: 0, zoom: 1 },
    hand,
    quality: 0,
  };

  return {
    scene,
    camera,
    bloom: without.has("bloom") ? undefined : { strength: 0.35, radius: 0.55, threshold: 0.9 },
    toneMapping: three.NeutralToneMapping,
    exposure: 1,
    orbit,
    resize() {
      camera.fov = fovAt(rox.width / rox.height);
      camera.updateProjectionMatrix();
    },
    update(dt) {
      // Following the theme, night moves as rox's fade does, and catches up
      // at its own pace after a setting changes; held, it turns at that pace.
      const darkness = rox.palette.darkness;
      if (following()) night = Math.min(Math.max(night + darkness - darknessWas, 0), 1);
      darknessWas = darkness;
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

      // The window's own colour, for the sky to lean toward. That's the
      // background: the stage is the solid colour right round the picture,
      // which the edges fade into, and rox can name it apart from the
      // window's tint (under song theming it has sent the untinted theme's).
      const window = rox.palette.background;
      window.getHSL(groundHsl, "srgb");
      frame.groundHue.h = groundHsl.h;
      frame.groundHue.s = groundHsl.s;
      frame.groundWeight = groundWeight(window, rgb);

      const pointer = rox.pointer;
      const toward = pointer.over ? { x: pointer.x * 2 - 1, y: pointer.y * 2 - 1 } : { x: 0, y: 0 };
      lean.x += (toward.x - lean.x) * Math.min(dt * 1.5, 1);
      lean.y += (toward.y - lean.y) * Math.min(dt * 1.5, 1);
      touchWith(dt);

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
        stage: edgeColour(),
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

      frame.view.yaw = orbit.yaw;
      frame.view.pitch = orbit.pitch;
      frame.view.zoom = orbit.zoom;

      sky.update(frame);
      glass.update(frame);
      orbs.update(frame);
      bubbles.update(frame, touch);
      motes.update(frame, bubbles, touch);
      flare.update(frame);

      camera.position.x = lean.x * 0.6;
      camera.position.y = -lean.y * 0.35;
      camera.lookAt(0, 0, 0);
    },
  };

  /**
   * What the picture's edges fade into: the stage rox names round the
   * picture, or nothing when it names none. Under song theming rox has sent
   * the untinted theme's background as the stage while the window wears the
   * cover's tint, which drew a dark rim round a cream window, so while the
   * cover's colours come the window's own background stands in for it.
   */
  function edgeColour(): THREE.Color | null {
    const { stage, artPrimary, background } = rox.palette;
    if (stage === null) return null;
    return artPrimary !== null ? background : stage;
  }

  /**
   * The pointer, every way the scene answers it. Hovering lights the water
   * or the sky under it and the bubbles and dust drift aside; a press pops
   * the bubble under it; a click on the water sends a ring out, and on the
   * sky blows a bubble; a left drag carries the air and wakes the water. The
   * middle and right buttons and scroll are the orbit's. With no pointer, as
   * behind a backdrop, all of it stays still.
   */
  function touchWith(dt: number): void {
    const pointer = rox.pointer;
    const over = pointer.over;

    hand.amount += ((over ? 1 : 0) - hand.amount) * (1 - Math.exp(-dt / (over ? HAND_IN : HAND_OUT)));
    if (over) {
      const seen = sky.seen(pointer.x, pointer.y);
      hand.x = seen.x;
      hand.y = seen.y;
    }

    const at = { x: pointer.x * 2 - 1, y: 1 - pointer.y * 2 };
    const dragging = pointer.dragging("left");
    touch.at = over ? at : null;
    touch.stir = dragging ? { x: pointer.moved.x * 2, y: -pointer.moved.y * 2 } : null;

    // A press pops a bubble at once; the release decides the rest, so a
    // drag that starts on the water doesn't also ring it.
    if (pointer.pressed()) pressPopped = bubbles.popAt(at);
    if (pointer.clicked() && !pressPopped) {
      if (sky.wet(pointer.x, pointer.y)) sky.ringAt(pointer.x, pointer.y, 0.75);
      else bubbles.blow(at);
    }
    if (pointer.released()) pressPopped = false;

    // A drag wakes the water under it by how fast it moves, and leaves faint rings behind it there.
    const speed = Math.hypot(pointer.moved.x * frame.aspect, pointer.moved.y) / Math.max(dt, 1e-3);
    hand.stir += ((dragging ? Math.min(speed * 0.8, 1) : 0) - hand.stir) * Math.min(dt * 4, 1);
    trail -= dt;
    if (dragging && speed > 0.15 && trail < 0 && sky.wet(pointer.x, pointer.y)) {
      sky.ringAt(pointer.x, pointer.y, 0.22);
      trail = TRAIL_EVERY;
    }
  }
}

export default makeAero();
