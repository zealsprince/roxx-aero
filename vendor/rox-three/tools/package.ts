import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import type { Manifest } from "../src/visual.ts";
import { badManifest, BUNDLE, LAUNCHER, MANIFEST, rendererJson } from "./manifest.ts";
import { pack } from "./pack.ts";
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
    version: { type: "string" },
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

const version = options.version ??
  await Deno.readTextFile("deno.json").then((text) => JSON.parse(text).version).catch(() => undefined);
if (typeof version !== "string" || version === "") {
  console.error("no version: pass --version, or set `version` in deno.json");
  Deno.exit(2);
}

const visualPath = await Deno.realPath(given.endsWith(".ts") ? given : `visuals/${given}.ts`);
const name = visualPath.replace(/^.*\//, "").replace(/\.ts$/, "");
const id = options.id ?? `zealsprince-three-${name}`;
if (!ID.test(id)) {
  console.error(`${id} isn't an id rox takes: lowercase letters, digits and dashes`);
  Deno.exit(2);
}

const { manifest }: { manifest?: Manifest } = await import(pathToFileURL(visualPath).href);
if (manifest === undefined) {
  console.error(`${given} exports no manifest`);
  Deno.exit(2);
}

const bad = badManifest(manifest);
if (bad !== null) {
  console.error(`${given}: rox would refuse this manifest: ${bad}`);
  Deno.exit(2);
}

const out = `dist/${id}`;
await Deno.remove(out, { recursive: true }).catch(() => {});
await Deno.mkdir(`${out}/bin`, { recursive: true });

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

// An import left for run time would be fetched, and the launcher allows no fetch.
const code = await Deno.readTextFile(`${out}/${BUNDLE}`);
const outside = code.match(
  /\bfrom\s+["'](?:npm:|jsr:|https?:)[^"']*["']|\bimport\(\s*["'](?:npm:|jsr:|https?:)/,
);
if (outside !== null) {
  console.error(`the bundle still imports from outside: ${outside[0]}`);
  Deno.exit(1);
}

// FFI can do anything this user can, so these Deno permissions are no sandbox.
const launcher = `#!/bin/sh
# Everything it runs is in ${BUNDLE}, so it's denied the network.
here=$(cd "$(dirname "$0")/.." && pwd)

if [ "$1" = "--version" ]; then
  exec deno --version
fi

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

const pictures: { name: string; line: string }[] = [];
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
  pictures.push({
    name,
    line: `${name} (${picture.width}x${picture.height}, ${(data.length / 1024).toFixed(0)} KB)`,
  });
}

const renderer = rendererJson({
  id,
  version,
  author: options.author,
  license: options.license,
  manifest,
});
await Deno.writeTextFile(`${out}/${MANIFEST}`, JSON.stringify(renderer, null, 2) + "\n");

for (const file of [MANIFEST, BUNDLE, ...pictures.map((picture) => picture.name)]) {
  await Deno.chmod(`${out}/${file}`, 0o644);
}
await Deno.chmod(`${out}/bin/${LAUNCHER}`, 0o755);

const size = (await Deno.stat(`${out}/${BUNDLE}`)).size;
console.log(`${out}: ${MANIFEST}, bin/${LAUNCHER}, ${BUNDLE} (${(size / 1048576).toFixed(1)} MB)`);
for (const picture of pictures) console.log(`  ${picture.line}`);

const archive = `${out}.roxr`;
await pack(out, archive);
const packed = await Deno.readFile(archive);
const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", packed));
const sum = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
console.log(`${archive}: ${packed.length} bytes, sha256 ${sum}`);
