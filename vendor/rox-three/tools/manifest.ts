// The plugin.json a visual's package carries, from its manifest export.
// Pure, so the tests hold it to rox's rules without writing a package.

import { DEFAULT_POOL } from "../src/hub.ts";
import type { Manifest } from "../src/visual.ts";

export const BUNDLE = "rox-three.js";
export const LAUNCHER = "rox-three";

export interface PackageInfo {
  id: string;
  version: string;
  author: string;
  manifest: Manifest;
}

/**
 * rox's renderer manifest: a script entry run by the launcher in bin/, and
 * under `capabilities.renderer` only the keys rox reads. Each grant is
 * written only when the visual asks, since the enable card lists each one
 * and a key set to false would still be a key the user has to read past.
 */
export function pluginJson({ id, version, author, manifest }: PackageInfo): Record<string, unknown> {
  const renderer: Record<string, unknown> = { label: manifest.label, palette: true };
  if (manifest.cover) renderer.cover = true;
  if (manifest.spectrum) renderer.spectrum = true;
  if (manifest.rests) renderer.rests = true;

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
    meta: {
      author,
      description: `${manifest.description} Drawn with Three.js under Deno, which has to be on PATH.`,
    },
    capabilities: { renderer },
  };
}
