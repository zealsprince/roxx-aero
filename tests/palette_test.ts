import { assert, assertEquals } from "./assert.ts";
import { DAY, easeTheme, NIGHT, THEME_EASE } from "../src/palette.ts";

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
