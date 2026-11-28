// Lays out a visual as a rox renderer package in dist/<id>/: plugin.json, a
// launcher in bin/, and the host, the visual and three bundled into one
// file, so nothing is fetched when rox starts it.
//
//   deno task package field
//   deno run ... tools/package.ts path/to/visual.ts --id my-visual
//
// Paths are the working folder's, so a repo that vendors rox-three runs this
// file from its vendored copy and gets its own dist/ and .cache/, bundled
// through its own deno.json.

import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import type { Manifest } from "../src/visual.ts";
import { badManifest, BUNDLE, LAUNCHER, pluginJson } from "./manifest.ts";
import { checkPicture, packagedName } from "./previews.ts";
import { command } from "./spawn.ts";

/** The ROX_ names the host reads, and all the environment it's granted. */
const ENV = [
  "ROX_RENDER_API",
  "ROX_FRAMES_WIDTH",
  "ROX_FRAMES_HEIGHT",
  "ROX_FRAMES_FD",
  "ROX_COVER_FD",
  "ROX_SPECTRUM_FD",
];

const { values: options, positionals } = parseArgs({
  args: Deno.args,
  allowPositionals: true,
  options: {
    id: { type: "string" },
    version: { type: "string", default: "0.1.0" },
    author: { type: "string", default: "zealsprince" },
    license: { type: "string" },
  },
});

const ID = /^[a-z0-9-]+$/;
const given = positionals[0];
if (given === undefined) {
  console.error(
    "usage: deno task package <visual in visuals/, or a path to one> [--id ID] [--version V] [--license SPDX]",
  );
  Deno.exit(2);
}

// A bare name is a file in visuals/, the way this repo's own visuals are packaged.
const visualPath = await Deno.realPath(given.endsWith(".ts") ? given : `visuals/${given}.ts`);
const name = visualPath.replace(/^.*\//, "").replace(/\.ts$/, "");
const id = options.id ?? `rox-three-${name}`;
if (!ID.test(id)) {
  console.error(`${id} isn't an id rox takes: lowercase letters, digits and dashes`);
  Deno.exit(2);
}

const { manifest }: { manifest?: Manifest } = await import(pathToFileURL(visualPath).href);
if (manifest === undefined) {
  console.error(`${given} exports no manifest`);
  Deno.exit(2);
}

// rox refuses a bad declaration on its Renderers page, after the package is
// installed, so it's refused here first with the same reason.
const bad = badManifest(manifest);
if (bad !== null) {
  console.error(`${given}: rox would refuse this manifest: ${bad}`);
  Deno.exit(2);
}

const out = `dist/${id}`;
await Deno.remove(out, { recursive: true }).catch(() => {});
await Deno.mkdir(`${out}/bin`, { recursive: true });

// The bundle's entry: the visual and its manifest handed to the host.
const host = new URL("../src/host.ts", import.meta.url).href;
const entry = `.cache/entry-${id}.ts`;
await Deno.mkdir(".cache", { recursive: true });
await Deno.writeTextFile(
  entry,
  `import visual, { manifest } from "${
    pathToFileURL(visualPath).href
  }";\nimport { run } from "${host}";\n\nawait run(visual, manifest);\n`,
);

const bundle = await command("deno", {
  args: ["bundle", "--quiet", "--platform", "deno", "--output", `${out}/${BUNDLE}`, entry],
}).output();
if (!bundle.success) {
  console.error(new TextDecoder().decode(bundle.stderr));
  Deno.exit(1);
}

// Everything has to be inside the bundle: an import left for run time
// would be fetched, and the launcher allows no fetch.
const code = await Deno.readTextFile(`${out}/${BUNDLE}`);
const outside = code.match(
  /\bfrom\s+["'](?:npm:|jsr:|https?:)[^"']*["']|\bimport\(\s*["'](?:npm:|jsr:|https?:)/,
);
if (outside !== null) {
  console.error(`the bundle still imports from outside: ${outside[0]}`);
  Deno.exit(1);
}

// rox runs a script entry as `<interpreter> <path>` from the package's
// folder, finding the interpreter in the package's bin/ first. Deno's
// permissions here: FFI for mmap, which can do anything this user can, so
// they're no sandbox; reading this folder; the ROX_ variables; no network.
const launcher = `#!/bin/sh
# Starts the rox-three host for rox: rox runs this from the package's folder
# with the full path of ${BUNDLE}. Everything it runs is in that one file,
# so it fetches nothing and is denied the network.
here=$(cd "$(dirname "$0")/.." && pwd)

if [ "$1" = "--version" ]; then
  exec deno --version
fi

# rox hands over the script's full path. A relative one is the package's.
script=\${1:-${BUNDLE}}
case "$script" in
  /*) ;;
  *) script="$here/$script" ;;
esac

export DENO_NO_UPDATE_CHECK=1
exec deno run \\
  --cached-only --no-remote --no-npm --no-config --no-lock --no-prompt \\
  --deny-net \\
  --allow-ffi \\
  --allow-read="$here" \\
  --allow-env=${ENV.join(",")} \\
  --v8-flags=--expose-gc \\
  "$script"
`;
await Deno.writeTextFile(`${out}/bin/${LAUNCHER}`, launcher);
await Deno.chmod(`${out}/bin/${LAUNCHER}`, 0o755);

// Each preview is read from beside the visual and checked as rox's packer
// checks it, then copied under the name plugin.json gives it.
const pictures: string[] = [];
for (const preview of manifest.previews ?? []) {
  const from = new URL(preview.file, pathToFileURL(visualPath));
  const name = packagedName(preview.file);

  let data: Uint8Array;
  try {
    data = await Deno.readFile(from);
  } catch {
    console.error(`${given}: no preview at ${from.pathname}: deno task shoot makes the ones with a shot`);
    Deno.exit(2);
  }

  const picture = checkPicture(name, data);
  if (typeof picture === "string") {
    console.error(`${given}: rox would refuse this preview: ${picture}`);
    Deno.exit(2);
  }

  await Deno.mkdir(`${out}/previews`, { recursive: true });
  await Deno.writeFile(`${out}/${name}`, data);
  pictures.push(`${name} (${picture.width}x${picture.height}, ${(data.length / 1024).toFixed(0)} KB)`);
}

const plugin = pluginJson({
  id,
  version: options.version,
  author: options.author,
  license: options.license,
  manifest,
});
await Deno.writeTextFile(`${out}/plugin.json`, JSON.stringify(plugin, null, 2) + "\n");

const size = (await Deno.stat(`${out}/${BUNDLE}`)).size;
console.log(`${out}: plugin.json, bin/${LAUNCHER}, ${BUNDLE} (${(size / 1048576).toFixed(1)} MB)`);
for (const picture of pictures) console.log(`  ${picture}`);
