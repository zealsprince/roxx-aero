import { assert, assertEquals } from "./assert.ts";
import { BUBBLES, manifest, responseAt } from "../src/aero.ts";
import { rendererJson } from "../../vendor/rox-three/tools/manifest.ts";

Deno.test("Aero asks for the spectrum and the palette, and nothing it doesn't use", () => {
  const json = rendererJson({ id: "zealsprince-aero", version: "0.1.0", author: "zealsprince", manifest });
  const renderer = (json.capabilities as { renderer: Record<string, unknown> }).renderer;

  assertEquals([json.id, json.name, renderer.label], ["zealsprince-aero", "Aero", "Aero"]);
  assertEquals([renderer.spectrum, renderer.palette], [true, true]);
  assert(
    !("cover" in renderer) && !("rests" in renderer) && !("gpu" in renderer),
    "no cover, no resting, no texture",
  );
});

Deno.test("the five signals: three bands, a level and a beat on the low band", () => {
  const json = rendererJson({ id: "zealsprince-aero", version: "0.1.0", author: "zealsprince", manifest });
  const signals =
    (json.capabilities as { renderer: { signals: { kind: string; low?: number }[] } }).renderer.signals;
  assertEquals(signals.map((s) => s.kind), ["band", "band", "band", "level", "beat"]);
  assertEquals(signals[4].low, 30);
});

Deno.test("Aero follows its pane and declares four settings rox takes", () => {
  const json = rendererJson({ id: "zealsprince-aero", version: "0.1.0", author: "zealsprince", manifest });
  const renderer = (json.capabilities as { renderer: Record<string, unknown> }).renderer;
  const settings = renderer.settings as { key: string; title: string; apply: string }[];

  assertEquals(renderer.resizes, true);
  assertEquals(settings.map((s) => s.key), ["time", "bubbles", "lively", "aurora"]);
  assertEquals(settings.map((s) => s.title), ["Time of Day", "Bubbles", "Calm to Lively", "Aurora"]);
  assert(settings.every((s) => s.apply === "line"), "every one eases in on a line, none restarts it");
});

Deno.test("Calm to Lively at its default is the scene as it was made", () => {
  assertEquals(responseAt(50), 1);
  assert(responseAt(0) < 0.5 && responseAt(100) > 1.5, `${responseAt(0)} ${responseAt(100)}`);
  assertEquals(BUBBLES.some, 1);
});
