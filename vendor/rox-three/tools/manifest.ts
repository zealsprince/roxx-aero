import { DEFAULT_POOL } from "../src/hub.ts";
import { badSettings, type Setting } from "../src/settings.ts";
import type { Manifest } from "../src/visual.ts";
import { badPreviews, previewsJson } from "./previews.ts";

export const MANIFEST = "renderer.json";
export const BUNDLE = "rox-three.js";
export const RUNTIME = "deno";

/** The ROX_ names the host reads, and all the environment it's granted. */
export const ENV = [
  "ROX_RENDER_API",
  "ROX_FRAMES_WIDTH",
  "ROX_FRAMES_HEIGHT",
  "ROX_FRAMES_FD",
  "ROX_COVER_FD",
  "ROX_SPECTRUM_FD",
];

/**
 * How rox starts the bundle: Deno itself, so it holds the handles rox lends on Windows. rox
 * starts it in the package's folder, which `--allow-read=.` names. FFI can do anything this
 * user can, so these permissions are no sandbox.
 */
export const RUN_ARGS = [
  "run",
  "--cached-only",
  "--no-remote",
  "--no-npm",
  "--no-config",
  "--no-lock",
  "--no-prompt",
  "--deny-net",
  "--allow-ffi",
  "--allow-read=.",
  `--allow-env=${ENV.join(",")}`,
  "--v8-flags=--expose-gc",
];

export interface PackageInfo {
  id: string;
  version: string;
  author: string;
  license?: string;
  manifest: Manifest;
}

export function badManifest(manifest: Manifest): string | null {
  if (typeof manifest.label !== "string" || manifest.label.trim() === "") return "the manifest has no label";
  if (manifest.resizes !== undefined && typeof manifest.resizes !== "boolean") {
    return "resizes is true or false";
  }
  return badSettings(manifest.settings) ?? badPreviews(manifest.previews);
}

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

export function rendererJson(
  { id, version, author, license, manifest }: PackageInfo,
): Record<string, unknown> {
  const bad = badManifest(manifest);
  if (bad !== null) throw new Error(bad);

  const renderer: Record<string, unknown> = { label: manifest.label, palette: true };
  if (manifest.cover) renderer.cover = true;
  if (manifest.spectrum) renderer.spectrum = true;
  if (manifest.rests) renderer.rests = true;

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
    entry: { script: { path: BUNDLE, interpreter: RUNTIME, args: RUN_ARGS } },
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
