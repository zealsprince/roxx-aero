import * as THREE from "three/webgpu";

import { assert, assertEquals } from "./assert.ts";
import { Bubbles, type Touch } from "../src/bubbles.ts";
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
    groundHue: { h: 0, s: 0 },
    groundWeight: 0,
    view: { yaw: 0, pitch: 0, zoom: 1 },
    hand: { x: 0.5, y: 0.5, amount: 0, stir: 0 },
    quality: 0,
  };
  return { camera, bubbles, frame };
}

const AWAY: Touch = { at: null, stir: null };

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
  const touch: Touch = { at: { x: 0, y: 0 }, stir: null };
  for (let i = 0; i < 60 * 6; i++) {
    frame.elapsed = i * DT;
    bubbles.update(frame, touch);
  }

  const near = onPicture(bubbles, camera).filter((p) => Math.hypot(p.x * camera.aspect, p.y) < 0.08);
  assert(near.length <= 1, `${near.length} bubbles still crowd the pointer`);
});

Deno.test("a press pops the bubble under the pointer, and a beat pops a few", () => {
  const { camera, bubbles, frame } = scene();
  let pops = 0;
  bubbles.onPop = () => pops++;
  bubbles.update(frame, AWAY);

  // Aim at the nearest bubble's glint, which sits on the bubble.
  const glint = bubbles.glintOf(0)!;
  const at = new THREE.Vector3(glint[0], glint[1], glint[2]).project(camera);
  assert(bubbles.popAt({ x: at.x, y: at.y }), "one was there");
  assert(pops === 1, `${pops} pops for one press`);
  assert(!bubbles.popAt({ x: 5, y: 5 }), "and off the picture there's none");

  frame.hit = true;
  frame.beat = 1;
  bubbles.update(frame, AWAY);
  assert(pops >= 2 && pops <= 5, `${pops} pops after a beat`);
});

Deno.test("a click on the sky blows a small bubble there, which grows in and keeps the count", () => {
  const { camera, bubbles, frame } = scene();
  bubbles.update(frame, AWAY);
  const count = bubbles.object.count;

  bubbles.blow({ x: -0.4, y: 0.5 });
  bubbles.update(frame, AWAY);
  assertEquals(bubbles.object.count, count);

  const shown = onPicture(bubbles, camera).filter((p) =>
    Math.hypot((p.x + 0.4) * camera.aspect, p.y - 0.5) < 0.1
  );
  assert(shown.length >= 1, "a bubble shows where the click was");
});

Deno.test("a second click leaves the first click's bubble where it was", () => {
  const { camera, bubbles, frame } = scene();
  bubbles.update(frame, AWAY);

  // High on the sky, where the first one is the highest bubble shown.
  bubbles.blow({ x: -0.4, y: 0.9 });
  bubbles.update(frame, AWAY);
  bubbles.blow({ x: 0.4, y: 0.9 });
  bubbles.update(frame, AWAY);

  for (const x of [-0.4, 0.4]) {
    const there = onPicture(bubbles, camera).filter((p) =>
      Math.hypot((p.x - x) * camera.aspect, p.y - 0.9) < 0.1
    );
    assert(there.length >= 1, `a bubble shows at ${x}`);
  }
});

Deno.test("a drag carries the bubbles near its path along with it", () => {
  // Two of the same scene, one dragged across and one left alone.
  const still = scene();
  const dragged = scene();
  const pointer = { x: -0.6, y: 0 };
  still.bubbles.update(still.frame, AWAY);
  dragged.bubbles.update(dragged.frame, AWAY);

  for (let i = 0; i < 30; i++) {
    pointer.x += 0.04;
    still.bubbles.update(still.frame, { at: { ...pointer }, stir: null });
    dragged.bubbles.update(dragged.frame, { at: { ...pointer }, stir: { x: 0.04, y: 0 } });
  }

  // Each bubble by its index, then how much further right the dragged ones went.
  let carried = 0;
  for (let i = 0; i < still.bubbles.object.count; i++) {
    const a = still.bubbles.glintOf(i);
    const b = dragged.bubbles.glintOf(i);
    if (a !== null && b !== null) carried += b[0] - a[0];
  }
  assert(carried > 1, `the dragged scene's bubbles went ${carried} further right in all`);
});

Deno.test("fewer bubbles fade out over a moment rather than vanishing, and come back the same way", () => {
  const { bubbles, frame } = scene();
  bubbles.update(frame, AWAY);
  const all = bubbles.object.count;

  frame.bubbles = 0.45;
  bubbles.update(frame, AWAY);
  assert(bubbles.object.count === all, `${bubbles.object.count} drawn the frame after, of ${all}`);

  for (let i = 0; i < 120; i++) bubbles.update(frame, AWAY);
  const few = bubbles.object.count;
  assert(few < all * 0.6, `${few} still drawn of ${all} after two seconds`);

  frame.bubbles = 1;
  bubbles.update(frame, AWAY);
  assert(bubbles.object.count > few, "the ones coming back are drawn at once, faint");
});
