import { assert, assertEquals } from "./assert.ts";
import * as THREE from "three/webgpu";

import {
  ACCENT_LEAN,
  auroraLean,
  DAY,
  easeTheme,
  GROUND_LEAN,
  groundLean,
  groundWeight,
  leanHue,
  NIGHT,
  THEME_EASE,
} from "../src/palette.ts";

Deno.test("the theme turns over its own ease, not at once", () => {
  let night = 0;
  for (let t = 0; t < THEME_EASE / 2; t += 1 / 60) night = easeTheme(night, 1, 1 / 60);
  assert(night > 0.4 && night < 0.6, `${night}`);

  for (let t = 0; t < THEME_EASE; t += 1 / 60) night = easeTheme(night, 1, 1 / 60);
  assertEquals(night, 1);
});

Deno.test("the schemes are the look's colours, every one a hex colour", () => {
  for (const scheme of [DAY, NIGHT]) {
    for (const value of Object.values(scheme).flat()) assert(/^#[0-9a-f]{6}$/.test(value), value);
  }
  assertEquals([DAY.sky[0], NIGHT.sky[0], DAY.nearTop], ["#0f6fd6", "#060d2e", "#7ee04a"]);
});

Deno.test("rox's amber accent leaves the aurora its own colours, and a cool accent leans it", () => {
  // #ffb300, rox's default accent, is at 42 degrees.
  assertEquals(auroraLean(42, 1), 0);
  assertEquals(auroraLean(200, 1), ACCENT_LEAN);
  assertEquals(auroraLean(280, 0.8), ACCENT_LEAN);

  // A hue just past the range leans it a little, and grey hardly at all.
  const edge = auroraLean(310, 1);
  assert(edge > 0 && edge < ACCENT_LEAN, `${edge}`);
  assert(auroraLean(200, 0.05) < ACCENT_LEAN * 0.2, "grey");

  // Red is as far from the range as yellow is, around the circle.
  assertEquals(auroraLean(0, 1), 0);
  assertEquals(auroraLean(350, 1), 0);
});

Deno.test("a grey window leans the scene nothing, a coloured one up to the caps", () => {
  const rgb = { r: 0, g: 0, b: 0 };
  assertEquals(groundWeight(new THREE.Color("#121212"), rgb), 0);
  assertEquals(groundWeight(new THREE.Color("#ededed"), rgb), 0);
  assert(groundWeight(new THREE.Color("#3a1020"), rgb) === 1, "a wine is coloured enough to lean fully");
  const pink = groundWeight(new THREE.Color("#f3e3e7"), rgb);
  assert(pink > 0.3 && pink < 1, `a pale pink leans part way: ${pink}`);

  const night = groundLean(1, 1);
  const day = groundLean(1, 0);
  assertEquals([night.upper, day.upper, day.lower], [
    GROUND_LEAN.night.upper,
    GROUND_LEAN.day.upper,
    GROUND_LEAN.day.lower,
  ]);
  assert(day.upper < day.lower, "by day the haze takes the window's hue, the blue above hardly");
  assertEquals(groundLean(0, 1), { upper: 0, lower: 0, water: 0 });
});

Deno.test("leaning keeps a colour's own lightness while it takes the ground's hue", () => {
  const scratch = { colour: new THREE.Color(), hsl: { h: 0, s: 0, l: 0 } };
  const sky = new THREE.Color(NIGHT.sky[0]);
  const before = sky.getHSL({ h: 0, s: 0, l: 0 }, "srgb");
  const wine = new THREE.Color("#3a1020").getHSL({ h: 0, s: 0, l: 0 }, "srgb");

  leanHue(sky, wine, 1, scratch);
  const after = sky.getHSL({ h: 0, s: 0, l: 0 }, "srgb");
  assert(Math.abs(after.l - before.l) < 0.02, `lightness ${before.l} to ${after.l}`);
  assert(
    Math.abs(after.h - wine.h) < 0.02 || Math.abs(after.h - wine.h) > 0.98,
    `hue ${after.h}, wine's ${wine.h}`,
  );
});
