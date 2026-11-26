import { assert, assertEquals } from "./assert.ts";
import { manifest } from "../src/aero.ts";
import { pluginJson } from "../vendor/rox-three/tools/manifest.ts";

Deno.test("Aero asks for the spectrum and the palette, and nothing it doesn't use", () => {
  const json = pluginJson({ id: "roxr-aero", version: "0.1.0", author: "zealsprince", manifest });
  const renderer = (json.capabilities as { renderer: Record<string, unknown> }).renderer;

  assertEquals([json.id, json.name, renderer.label], ["roxr-aero", "Aero", "Aero"]);
  assertEquals([renderer.spectrum, renderer.palette], [true, true]);
  assert(
    !("cover" in renderer) && !("rests" in renderer) && !("gpu" in renderer),
    "no cover, no resting, no texture",
  );
});

Deno.test("the five signals: three bands, a level and a beat on the low band", () => {
  const json = pluginJson({ id: "roxr-aero", version: "0.1.0", author: "zealsprince", manifest });
  const signals =
    (json.capabilities as { renderer: { signals: { kind: string; low?: number }[] } }).renderer.signals;
  assertEquals(signals.map((s) => s.kind), ["band", "band", "band", "level", "beat"]);
  assertEquals(signals[4].low, 30);
});
