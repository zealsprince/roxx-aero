// Renders a visual with no rox and no window, to numbered PPM frames or
// straight into a video through ffmpeg. The music comes from an audio file,
// decoded by ffmpeg into memory, or from a synthetic piece made in code. A
// fake rox works out the signals and the spectrum rox would send from it.
//
//   deno task preview visuals/field.ts [audio file] [options]

import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import * as THREE from "three/webgpu";

import { FFT_SIZE, Spectrum } from "../src/fft.ts";
import { headlessRenderer, packRows, Readback } from "../src/gpu.ts";
import { Hub } from "../src/hub.ts";
import { badSize, LINEAR_BINS, LOG_BINS } from "../src/layout.ts";
import { RoxState } from "../src/rox.ts";
import { rowsFromDb } from "../src/spectrum.ts";
import { Stage } from "../src/stage.ts";
import type { Manifest, Visual } from "../src/visual.ts";
import { COVER_NAMES, coverFromFile, generatedCover } from "./covers.ts";
import { PALETTES } from "./palettes.ts";
import { synth } from "./synth.ts";
import { command } from "../tools/spawn.ts";

const RATE = 60;
const SAMPLE_RATE = 48000;
/** The synthetic piece plays nothing for its first two seconds, so a visual's rest shows. */
const SYNTH_SILENCE = 2;
/** rox keeps sending signals lines for about a second after playback stops, saying so. */
const SETTLE = 1;

const USAGE = `usage: deno task preview <visual.ts> [audio file] [options]

  --size WxH          picture size, 16x16 to 3840x2160 (1280x720)
  --seconds S         how much to render (10)
  --start S           where in the audio file to start (0)
  --stop S            stop playback S seconds in, as rox does when paused
  --every K           keep every Kth frame of the 60 a second (1)
  --at S,S,...        keep only the frames at these seconds, named by them
  --palette NAME      ${Object.keys(PALETTES).join(", ")} (dark)
  --switch NAME@S,..  change to other palettes at those seconds
  --cover WHAT        ${COVER_NAMES.join(", ")}, an image, or an audio file's own cover
  --cover-at S        when the cover arrives (0)
  --spectrum WHEN     on, off, or as the visual's manifest asks (manifest)
  --pointer EVENTS    pointer events: X,Y@S moves there, X,Y@S! clicks there, leave@S
  --out DIR           where frames go (frames/preview/<visual>)
  --video FILE        write a video through ffmpeg instead of frames, with the audio`;

const { values: options, positionals } = parseArgs({
  args: Deno.args,
  allowPositionals: true,
  options: {
    size: { type: "string", default: "1280x720" },
    seconds: { type: "string", default: "10" },
    start: { type: "string", default: "0" },
    stop: { type: "string" },
    every: { type: "string", default: "1" },
    at: { type: "string" },
    palette: { type: "string", default: "dark" },
    switch: { type: "string" },
    cover: { type: "string" },
    "cover-at": { type: "string", default: "0" },
    spectrum: { type: "string", default: "manifest" },
    pointer: { type: "string" },
    out: { type: "string" },
    video: { type: "string" },
    help: { type: "boolean" },
  },
});

function fail(why: string): never {
  console.error(why);
  Deno.exit(2);
}

const [visualPath, audioPath] = positionals;
if (options.help || visualPath === undefined) fail(USAGE);

const [width, height] = options.size.split("x").map(Number);
const seconds = Number(options.seconds);
const start = Number(options.start);
const stopAt = options.stop !== undefined ? Number(options.stop) : Infinity;
const every = Math.max(1, Math.round(Number(options.every)));
const at = options.at?.split(",").map(Number).sort((a, b) => a - b) ?? null;
const name = visualPath.replace(/^.*\//, "").replace(/\.[jt]s$/, "");
const out = options.out ?? `frames/preview/${name}`;

if (badSize(width, height) !== null) fail(badSize(width, height)!);
if (PALETTES[options.palette] === undefined) fail(`no palette called ${options.palette}`);

const switches = (options.switch?.split(",") ?? []).map((part) => {
  const [palette, when] = part.split("@");
  if (PALETTES[palette] === undefined) fail(`no palette called ${palette}`);
  return { palette, frame: Math.round(Number(when) * RATE) };
});

type PointerEvent = { frame: number; x: number | null; y: number | null; click: boolean };
const pointerEvents: PointerEvent[] = (options.pointer?.split(";").filter(Boolean) ?? []).map((part) => {
  const [where, when] = part.split("@");
  const click = when.endsWith("!");
  const frame = Math.round(Number(when.replace("!", "")) * RATE);
  if (where === "leave") return { frame, x: null, y: null, click: false };
  const [x, y] = where.split(",").map(Number);
  return { frame, x, y, click };
});

/** The audio as mono samples at SAMPLE_RATE, from `start`, with what came just before it for the first window. */
async function decode(path: string): Promise<{ samples: Float32Array; offset: number }> {
  const lead = Math.min(start, FFT_SIZE / SAMPLE_RATE);
  const ffmpeg = command("ffmpeg", {
    args: [
      ...["-v", "error", "-ss", String(start - lead), "-t", String(seconds + lead + 0.1)],
      ...["-i", path, "-f", "f32le", "-ac", "1", "-ar", String(SAMPLE_RATE), "pipe:1"],
    ],
    stdout: "piped",
    stderr: "piped",
  });

  const { success, stdout, stderr } = await ffmpeg.output();
  if (!success) fail(`ffmpeg couldn't decode ${path}: ${new TextDecoder().decode(stderr).trim()}`);

  // A copy, so the floats start on a 4-byte boundary.
  const samples = new Float32Array(stdout.slice(0, stdout.length - (stdout.length % 4)).buffer);
  return { samples, offset: Math.round(lead * SAMPLE_RATE) };
}

const audio = audioPath !== undefined
  ? await decode(audioPath)
  : { samples: synth(start + seconds + 1, SAMPLE_RATE), offset: Math.round(start * SAMPLE_RATE) };

let cover: Uint8Array | null = null;
if (options.cover !== undefined && options.cover !== "none") {
  cover = COVER_NAMES.includes(options.cover)
    ? generatedCover(options.cover)
    : await coverFromFile(options.cover);
}

const module: { default: Visual; manifest?: Manifest } = await import(
  pathToFileURL(await Deno.realPath(visualPath)).href
);
const lendSpectrum = options.spectrum === "on" ||
  (options.spectrum === "manifest" && module.manifest?.spectrum === true);

const { renderer, target } = await headlessRenderer(width, height);
const state = new RoxState(THREE, width, height);
const hub = new Hub();
state.take({ type: "pool", entries: hub.pool });
state.take({ type: "palette", palette: PALETTES[options.palette] });
if (lendSpectrum) state.lendSpectrum();

const scene = await module.default(THREE, state.rox);
const stage = new Stage(THREE, renderer, scene);
stage.resize(width, height);
stage.render();
const readback = new Readback(renderer, target);

// Where frames go: PPM files, or ffmpeg's stdin.
await Deno.mkdir(out, { recursive: true });
let video: { child: Deno.ChildProcess; writer: WritableStreamDefaultWriter<Uint8Array> } | null = null;
if (options.video !== undefined) {
  const withAudio = audioPath !== undefined
    ? ["-ss", String(start), "-t", String(seconds), "-i", audioPath]
    : [];
  const child = command("ffmpeg", {
    args: [
      ...["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`],
      ...["-r", String(RATE / every), "-i", "pipe:0", ...withAudio],
      ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18"],
      ...(audioPath !== undefined ? ["-c:a", "aac", "-shortest"] : []),
      options.video,
    ],
    stdin: "piped",
  }).spawn();
  video = { child, writer: child.stdin.getWriter() };
}

const frame = new Uint8Array(width * height * 4);
let kept = 0;

async function keep(i: number): Promise<void> {
  const t = i / RATE;
  const due = at !== null ? at.length > 0 && t >= at[0] : i % every === 0;
  if (!due) return;

  if (video !== null) {
    await video.writer.write(frame);
    return;
  }

  const file = at !== null
    ? `t${at.shift()!.toFixed(2).padStart(6, "0")}.ppm`
    : `frame-${String(++kept).padStart(5, "0")}.ppm`;
  const header = new TextEncoder().encode(`P6 ${width} ${height} 255\n`);
  const rgb = new Uint8Array(header.length + width * height * 3);
  rgb.set(header);
  for (let p = 0, q = header.length; p < frame.length; p += 4, q += 3) {
    rgb[q] = frame[p];
    rgb[q + 1] = frame[p + 1];
    rgb[q + 2] = frame[p + 2];
  }
  await Deno.writeFile(`${out}/${file}`, rgb);
}

async function collect(i: number): Promise<void> {
  await readback.take(i, (rows) => packRows(rows, readback.bytesPerRow, frame, width, height));
  await keep(i);
}

const fft = new Spectrum();
const silence = new Float32Array(FFT_SIZE / 2 + 1).fill(-160);
const log = new Float32Array(LOG_BINS);
const linear = new Float32Array(LINEAR_BINS);
const total = Math.round(seconds * RATE);
const dt = 1 / RATE;
let cpu = 0;
const began = performance.now();

for (let i = 0; i < total; i++) {
  const t = i / RATE;

  // rox sends signals only while music plays, then for about a second after
  // it stops, saying so. The synthetic piece's silent start stands in for
  // nothing playing, and --stop for a pause.
  const begun = audioPath !== undefined || start + t >= SYNTH_SILENCE;
  const playing = begun && t < stopAt;
  const settling = begun && !playing && t < stopAt + SETTLE;
  if (playing || settling) {
    const end = audio.offset + Math.round(t * SAMPLE_RATE);
    const db = playing ? fft.analyse(audio.samples, end) : silence;
    const values = hub.step(db, SAMPLE_RATE / FFT_SIZE, dt);
    state.take({ type: "signals", values, time: start + Math.min(t, stopAt), playing });

    if (lendSpectrum) {
      rowsFromDb(db, SAMPLE_RATE / FFT_SIZE, log, linear);
      state.spectrum(log, linear, playing);
    }
  }

  for (const change of switches) {
    if (change.frame === i) state.take({ type: "palette", palette: PALETTES[change.palette] });
  }
  for (const event of pointerEvents) {
    if (event.frame === i) {
      const kind = event.x === null ? "leave" : event.click ? "down" : "move";
      state.take({ type: "pointer", kind, x: event.x, y: event.y, button: event.click ? "left" : null });
    }
    if (event.click && event.frame + 6 === i) {
      state.take({ type: "pointer", kind: "up", x: event.x, y: event.y, button: "left" });
    }
  }
  if (cover !== null && Math.abs(t - Number(options["cover-at"])) < dt / 2) state.cover(cover);

  // The visual's update and three's draw, the main thread's work under the
  // host but for the copy into the slot.
  const before = performance.now();
  state.step(dt);
  scene.update?.(dt);
  stage.render();
  cpu += performance.now() - before;

  readback.submit(i);
  if (i >= 2) await collect(i - 2);
}
for (let i = Math.max(total - 2, 0); i < total; i++) await collect(i);

if (video !== null) {
  await video.writer.close();
  await video.child.status;
}

const took = (performance.now() - began) / 1000;
console.error(
  `${total} frames in ${took.toFixed(1)} s, update and draw ${
    (cpu / total).toFixed(2)
  } ms a frame, written to ${options.video ?? out}`,
);
Deno.exit(0);
