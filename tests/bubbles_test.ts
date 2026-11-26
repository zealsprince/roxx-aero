import * as THREE from "three/webgpu";

import { assert } from "./assert.ts";
import { Bubbles } from "../src/bubbles.ts";
import { Glass } from "../src/glass.ts";
import { Listener } from "../src/listen.ts";
import type { Frame } from "../src/types.ts";

const DT = 1 / 60;

function scene() {
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const bubbles = new Bubbles(THREE, camera, new Glass(THREE));
  const frame: Frame = {
    dt: DT,
    elapsed: 0,
    aspect: 16 / 9,
    night: 0,
    bass: 0,
    mid: 0,
    high: 0,
    level: 0.5,
    beat: 0,
    hit: false,
    playing: true,
    listener: new Listener(),
    accent: new THREE.Color(),
    accentLean: 0.25,
    auroraLean: 0,
    aurora: 1,
    bubbles: 1,
    response: 1,
    stage: null,
    lean: { x: 0, y: 0 },
    quality: 0,
  };
  return { camera, bubbles, frame };
}

/** Where each bubble's glint shows on the picture, -1 to 1: a point on the bubble. */
function onPicture(bubbles: Bubbles, camera: THREE.PerspectiveCamera): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < bubbles.object.count; i++) {
    const glint = bubbles.glintOf(i);
    if (glint !== null) out.push(new THREE.Vector3(glint[0], glint[1], glint[2]).project(camera));
  }
  return out;
}

Deno.test("the pointer pushes bubbles out of the space around it", () => {
  const { camera, bubbles, frame } = scene();
  const pointer = { x: 0.5, y: 0.5, down: false };
  for (let i = 0; i < 60 * 6; i++) {
    frame.elapsed = i * DT;
    bubbles.update(frame, pointer);
  }

  const near = onPicture(bubbles, camera).filter((p) => Math.hypot(p.x * camera.aspect, p.y) < 0.08);
  assert(near.length <= 1, `${near.length} bubbles still crowd the pointer`);
});

Deno.test("a click pops the bubble under the pointer, and a beat pops a few", () => {
  const { camera, bubbles, frame } = scene();
  let pops = 0;
  bubbles.onPop = () => pops++;
  bubbles.update(frame, null);

  // Aim at the nearest bubble's glint, which sits on the bubble.
  const glint = bubbles.glintOf(0)!;
  const at = new THREE.Vector3(glint[0], glint[1], glint[2]).project(camera);
  const pointer = { x: at.x * 0.5 + 0.5, y: 0.5 - at.y * 0.5, down: false };
  bubbles.update(frame, pointer);
  bubbles.update(frame, { ...pointer, down: true });
  assert(pops === 1, `${pops} pops for one click`);

  frame.hit = true;
  frame.beat = 1;
  bubbles.update(frame, null);
  assert(pops >= 2 && pops <= 5, `${pops} pops after a beat`);
});

Deno.test("fewer bubbles fade out over a moment rather than vanishing, and come back the same way", () => {
  const { bubbles, frame } = scene();
  bubbles.update(frame, null);
  const all = bubbles.object.count;

  frame.bubbles = 0.45;
  bubbles.update(frame, null);
  assert(bubbles.object.count === all, `${bubbles.object.count} drawn the frame after, of ${all}`);

  for (let i = 0; i < 120; i++) bubbles.update(frame, null);
  const few = bubbles.object.count;
  assert(few < all * 0.6, `${few} still drawn of ${all} after two seconds`);

  frame.bubbles = 1;
  bubbles.update(frame, null);
  assert(bubbles.object.count > few, "the ones coming back are drawn at once, faint");
});
