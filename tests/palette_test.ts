import { assert, assertEquals } from "./assert.ts";
import { ACCENT_LEAN, auroraLean, DAY, easeTheme, NIGHT, THEME_EASE } from "../src/palette.ts";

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
