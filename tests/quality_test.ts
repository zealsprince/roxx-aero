import { assertEquals } from "./assert.ts";
import { DOWN_AFTER, LEVELS, Quality, UP_AFTER } from "../src/quality.ts";

const run = (quality: Quality, dt: number, seconds: number) => {
  for (let t = 0; t < seconds; t += dt) quality.observe(dt);
  return quality.level;
};

Deno.test("steady frames keep everything", () => {
  assertEquals(run(new Quality(), 1 / 60, 60), 0);
});

Deno.test("frames that keep running long step down, one level at a time", () => {
  const quality = new Quality();
  assertEquals(run(quality, 1 / 40, DOWN_AFTER + 0.6), 1);
  assertEquals(run(quality, 1 / 40, DOWN_AFTER + 0.1), 2);
  assertEquals(run(quality, 1 / 40, 10), LEVELS - 1);
});

Deno.test("one stall doesn't count, and steady frames step back up only after a long while", () => {
  const quality = new Quality();
  quality.observe(0.5);
  assertEquals(run(quality, 1 / 60, 5), 0);

  run(quality, 1 / 40, DOWN_AFTER + 0.6);
  assertEquals(run(quality, 1 / 60, UP_AFTER - 2), 1);
  assertEquals(run(quality, 1 / 60, 4), 0);
});
