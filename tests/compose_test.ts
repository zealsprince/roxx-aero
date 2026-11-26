import { assert } from "./assert.ts";
import { fovAt, horizonAt, orbReachAt, orbScaleAt, TALL, WIDE } from "../src/compose.ts";

const RULES = { horizonAt, orbReachAt, orbScaleAt, fovAt };

Deno.test("a tall panel and a wide picture keep the layouts they had", () => {
  assert(horizonAt(0.5) === 0.72 && horizonAt(TALL) === 0.72, `${horizonAt(0.5)}`);
  assert(horizonAt(WIDE) === 0.66 && horizonAt(2.4) === 0.66, `${horizonAt(2.4)}`);
  assert(orbReachAt(0.6) === 0.7 && orbReachAt(1.6) === 1, "the orbs' reach");
  assert(orbScaleAt(0.6) === 0.8 && orbScaleAt(1.6) === 1, "the orbs' size");
  assert(fovAt(1) === 40 && fovAt(WIDE) === 40 && fovAt(0.5) > 50, `${fovAt(0.5)}`);
});

Deno.test("every rule moves smoothly as the pane is dragged from tall to wide, with no jump", () => {
  for (const [name, rule] of Object.entries(RULES)) {
    // A step of a thousandth of the aspect, across where the old thresholds were.
    let worst = 0;
    for (let a = 0.4; a < 3; a += 0.001) worst = Math.max(worst, Math.abs(rule(a + 0.001) - rule(a)));

    const span = Math.abs(rule(0.4) - rule(3)) || 1;
    assert(worst < span * 0.005, `${name} moves ${worst} in one step, of ${span} in all`);
  }
});

Deno.test("the old thresholds sit inside the blend, not at an edge of it", () => {
  // At 1:1 and 3:2, where a step used to be, the horizon is part way.
  for (const aspect of [1, 1.5]) {
    const h = horizonAt(aspect);
    assert(h < 0.72 && h > 0.66, `${aspect}: ${h}`);
  }
});
