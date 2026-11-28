// Makes a visual's previews: each one its manifest declares with a `shot` is
// drawn by the headless preview at that moment, in that palette and size,
// with the fake rox playing the built-in piece or the audio file it names,
// and written where the manifest says, as WebP, PNG or JPEG by its name.
//
//   deno task shoot field
//   deno task shoot path/to/visual.ts [--only NAME] [--quality Q]
//
// ffmpeg encodes, the same one the preview makes clips with. A repo that
// vendors rox-three runs this from its vendored copy. Its task allows any
// program to run: Deno refuses a scoped --allow-run to a child that keeps
// LD_LIBRARY_PATH, and the preview needs it for the Vulkan loader.

import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import type { Manifest } from "../src/visual.ts";
import { checkPicture, formatOf, packagedName } from "./previews.ts";
import { command } from "./spawn.ts";

const { values: options, positionals } = parseArgs({
  args: Deno.args,
  allowPositionals: true,
  options: {
    only: { type: "string" },
    quality: { type: "string", default: "82" },
  },
});

function fail(why: string): never {
  console.error(why);
  Deno.exit(2);
}

const given = positionals[0];
if (given === undefined) fail("usage: deno task shoot <visual in visuals/, or a path to one> [--only NAME]");

const visualPath = await Deno.realPath(given.endsWith(".ts") ? given : `visuals/${given}.ts`);
const { manifest }: { manifest?: Manifest } = await import(pathToFileURL(visualPath).href);
const shots = (manifest?.previews ?? []).filter((p) => p.shot !== undefined);
if (shots.length === 0) fail(`${given} declares no previews with a shot`);

const headless = new URL("../preview/headless.ts", import.meta.url).pathname;
const quality = Number(options.quality);
const decoder = new TextDecoder();

for (const preview of shots) {
  const name = packagedName(preview.file).slice("previews/".length);
  if (options.only !== undefined && options.only !== name) continue;

  const shot = preview.shot!;
  const into = new URL(preview.file, pathToFileURL(visualPath)).pathname;
  const frames = `frames/shoot/${name.replace(/\.[^.]+$/, "")}`;
  await Deno.remove(frames, { recursive: true }).catch(() => {});

  // The preview draws every frame up to the moment, so the music, the
  // pointer and any settings have had the time they take.
  const args = [
    "run",
    ...["--allow-read", "--allow-write=frames", "--allow-run=ffmpeg", "--allow-env", "--deny-net"],
    "--v8-flags=--expose-gc",
    headless,
    visualPath,
    ...(shot.audio !== undefined ? [shot.audio] : []),
    ...["--seconds", String(shot.at + 0.05), "--at", String(shot.at)],
    ...["--palette", shot.palette ?? "dark", "--size", shot.size ?? "1280x720", "--out", frames],
    ...(shot.start !== undefined ? ["--start", String(shot.start)] : []),
    ...(shot.cover !== undefined ? ["--cover", shot.cover] : []),
    ...(shot.pointer !== undefined ? ["--pointer", shot.pointer] : []),
    ...Object.entries(shot.settings ?? {}).flatMap(([key, value]) => ["--set", `${key}=${value}`]),
  ];
  // Straight through, loader variables and all: the preview's WebGPU finds
  // the Vulkan loader on LD_LIBRARY_PATH, which `command` strips.
  const drawn = await new Deno.Command(Deno.execPath(), { args, stdout: "piped", stderr: "piped" }).output();
  if (!drawn.success) fail(`${name}: the preview failed:\n${decoder.decode(drawn.stderr)}`);

  const ppm = [...Deno.readDirSync(frames)].find((entry) => entry.name.endsWith(".ppm"));
  if (ppm === undefined) fail(`${name}: the preview wrote no frame at ${shot.at} s`);

  // A WebP at this quality keeps a soft scene's gradients without bands at a
  // tenth of a PNG's size; a PNG is lossless and a JPEG for whoever wants one.
  const format = formatOf(name);
  const encode = format === "webp"
    ? ["-c:v", "libwebp", "-quality", String(quality), "-compression_level", "6"]
    : format === "jpeg"
    ? ["-q:v", "3"]
    : ["-c:v", "png"];
  await Deno.mkdir(into.replace(/\/[^/]*$/, ""), { recursive: true });
  const encoded = await command("ffmpeg", {
    args: ["-v", "error", "-y", "-i", `${frames}/${ppm.name}`, ...encode, into],
    stderr: "piped",
  }).output();
  if (!encoded.success) fail(`${name}: ffmpeg couldn't encode it: ${decoder.decode(encoded.stderr)}`);

  const picture = checkPicture(packagedName(preview.file), await Deno.readFile(into));
  if (typeof picture === "string") fail(`${name}: rox would refuse it: ${picture}`);

  const size = (await Deno.stat(into)).size;
  console.log(`${preview.file}: ${picture.width}x${picture.height}, ${(size / 1024).toFixed(0)} KB`);
}
