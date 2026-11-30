// The renderer.json a visual's package carries, from its manifest export.
// Pure, so the tests hold it to rox's rules without writing a package.

import { DEFAULT_POOL } from "../src/hub.ts";
import { badSettings, type Setting } from "../src/settings.ts";
import type { Manifest } from "../src/visual.ts";
import { badPreviews, previewsJson } from "./previews.ts";

/** The manifest's file name, which rox requires of a renderer, as `.roxr` is its archive's extension. */
export const MANIFEST = "renderer.json";
export const BUNDLE = "rox-three.js";
export const LAUNCHER = "rox-three";
/** The program the launcher runs, as it's named on PATH. */
export const RUNTIME = "deno";

export interface PackageInfo {
  id: string;
  version: string;
  author: string;
  /** An SPDX expression for the package, shown on its card and needed by a catalogue. */
  license?: string;
  manifest: Manifest;
}

/** Why rox would refuse what this manifest declares, or null when it takes it. */
export function badManifest(manifest: Manifest): string | null {
  if (typeof manifest.label !== "string" || manifest.label.trim() === "") return "the manifest has no label";
  if (manifest.resizes !== undefined && typeof manifest.resizes !== "boolean") {
    return "resizes is true or false";
  }
  return badSettings(manifest.settings) ?? badPreviews(manifest.previews);
}

/**
 * A setting as renderer.json carries it: the fields rox reads, in the guide's
 * order, and nothing a typo added.
 */
function settingJson(setting: Setting): Record<string, unknown> {
  const out: Record<string, unknown> = { key: setting.key, type: setting.type, title: setting.title };
  if (setting.type === "enum") out.choices = setting.choices.map(({ value, label }) => ({ value, label }));
  if (setting.type === "number") {
    out.min = setting.min;
    out.max = setting.max;
    if (setting.step !== undefined) out.step = setting.step;
  }
  if (setting.default !== undefined) out.default = setting.default;
  out.apply = setting.apply ?? "line";
  return out;
}

/**
 * rox's renderer manifest: a script entry run by the launcher in bin/, and
 * under `capabilities.renderer` only the keys rox reads. Each grant is
 * written only when the visual asks, since the enable card lists each one
 * and a key set to false would still be a key the user has to read past.
 * It throws on a manifest `badManifest` refuses.
 */
export function rendererJson(
  { id, version, author, license, manifest }: PackageInfo,
): Record<string, unknown> {
  const bad = badManifest(manifest);
  if (bad !== null) throw new Error(bad);

  const renderer: Record<string, unknown> = { label: manifest.label, palette: true };
  if (manifest.cover) renderer.cover = true;
  if (manifest.spectrum) renderer.spectrum = true;
  if (manifest.rests) renderer.rests = true;

  // A three scene re-aspects through its camera, so a visual follows its
  // target's size unless it says it can't.
  if (manifest.resizes !== false) renderer.resizes = true;
  if (manifest.settings !== undefined && manifest.settings.length > 0) {
    renderer.settings = manifest.settings.map(settingJson);
  }

  renderer.signals = DEFAULT_POOL.map(({ kind, low, high, name, response }) => ({
    kind,
    ...(low !== undefined ? { low, high } : {}),
    name,
    response,
    threshold: 0,
  }));

  return {
    id,
    name: manifest.label,
    version,
    api: 1,
    entry: { script: { path: BUNDLE, interpreter: LAUNCHER } },
    // The launcher runs Deno from PATH. Declaring it lets rox say when it's
    // missing and lend the sandbox a Deno kept outside the system's folders.
    programs: [RUNTIME],
    meta: {
      author,
      ...(license !== undefined && license !== "" ? { license } : {}),
      description: `${manifest.description} Drawn with Three.js under Deno, which has to be on PATH.`,
      ...(manifest.previews !== undefined && manifest.previews.length > 0
        ? { previews: previewsJson(manifest.previews) }
        : {}),
    },
    capabilities: { renderer },
  };
}
