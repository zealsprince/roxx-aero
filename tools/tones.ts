// A test piece made in code, for previewing against music with real
// dynamics without anyone's library: a rest, a pad, a melody of separate
// notes climbing through five octaves so each one lands in its own part of
// the spectrum, then a groove with a kick, hats and a bass under the melody,
// a breakdown, and a loud, clipped master at the end where a band would pin.
//
//   deno task tones                  writes .cache/tones.flac
//   deno task tones out.mp3 --cover 3fb8ff --seconds 20 --from 14
//
// The raw samples go to ffmpeg, which encodes them, with a cover of one
// colour when one is asked for, as rox's library reads one from a file.

import { parseArgs } from "node:util";

import { command } from "../vendor/rox-three/tools/spawn.ts";

const RATE = 48000;
const BPM = 120;

/** The piece's sections, in seconds. */
export const SECTIONS = {
  rest: [0, 2],
  pad: [2, 6],
  melody: [6, 14],
  groove: [14, 30],
  breakdown: [30, 34],
  loud: [34, 44],
} as const;
export const LENGTH = 44;

/** C major arpeggios from C2 up to C7 and back, a note every quarter second. */
function melodyNote(t: number): { hz: number; since: number } {
  const steps = [0, 4, 7];
  const up: number[] = [];
  for (let octave = 2; octave <= 6; octave++) for (const s of steps) up.push(12 * (octave + 1) + s);
  const notes = [...up, 12 * 8, ...up.slice().reverse()];

  const step = 0.25;
  const n = Math.floor(t / step);
  const midi = notes[n % notes.length];
  return { hz: 440 * 2 ** ((midi - 69) / 12), since: t - n * step };
}

function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x8000_0000 - 1;
  };
}

export function piece(seconds = LENGTH, from = 0): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * RATE));
  const random = noise(7);
  const beat = 60 / BPM;
  const chord = [130.8, 164.8, 196, 261.6];
  let hatState = 0;

  const inside = (t: number, [a, b]: readonly [number, number]) => t >= a && t < b;

  for (let i = 0; i < out.length; i++) {
    const t = from + i / RATE;
    if (inside(t, SECTIONS.rest) || t >= LENGTH) continue;

    let sample = 0;

    // The pad: four soft sines, swelling slowly, under everything.
    const swell = 0.6 + 0.4 * Math.sin(t * 0.5);
    sample += chord.reduce((sum, f) => sum + Math.sin(2 * Math.PI * f * t), 0) * 0.025 * swell;

    // The melody: a sine with a touch of its octave, each note struck and
    // let go well before the next, so they read as separate events.
    if (t >= SECTIONS.melody[0]) {
      const { hz, since } = melodyNote(t - SECTIONS.melody[0]);
      const envelope = Math.min(since / 0.005, 1) * Math.exp(-since * 9);
      sample += (Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(4 * Math.PI * hz * t)) * 0.22 * envelope;
    }

    const grooving = inside(t, SECTIONS.groove) || inside(t, SECTIONS.loud);
    if (grooving) {
      const inBeat = (t - SECTIONS.groove[0]) % beat;
      const inHalf = (t - SECTIONS.groove[0] + beat / 2) % beat;

      // The kick: a sine falling from 150 to 48 Hz under a fast decay.
      const phase = 2 * Math.PI * (48 * inBeat + (102 / 30) * (1 - Math.exp(-inBeat * 30)));
      sample += Math.sin(phase) * Math.exp(-inBeat * 10) * 0.7;

      // The bass, ducked by the kick.
      const bar = Math.floor((t - SECTIONS.groove[0]) / (4 * beat));
      const note = [65.4, 65.4, 87.3, 98][bar % 4];
      sample += Math.sin(2 * Math.PI * note * t) * 0.12 * (1 - Math.exp(-inBeat * 8));

      // Hats on the off-beats: noise, high-passed by differencing.
      const hiss = random();
      sample += (hiss - hatState) * 0.1 * Math.exp(-inHalf * 50);
      hatState = hiss;
    }

    // The loud master: driven hard into a soft clip, the way a loud record
    // holds its bass near the top.
    if (inside(t, SECTIONS.loud)) sample = Math.tanh(sample * 3.5) * 0.95;

    out[i] = Math.max(-1, Math.min(1, sample));
  }
  return out;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: Deno.args,
    allowPositionals: true,
    options: {
      cover: { type: "string" },
      seconds: { type: "string" },
      from: { type: "string", default: "0" },
      title: { type: "string", default: "Tones" },
    },
  });

  const path = positionals[0] ?? ".cache/tones.flac";
  const from = Number(values.from);
  const seconds = values.seconds !== undefined ? Number(values.seconds) : LENGTH - from;
  const samples = piece(seconds, from);

  await Deno.mkdir(path.replace(/\/[^/]*$/, "") || ".", { recursive: true });
  const cover = values.cover !== undefined
    ? ["-f", "lavfi", "-i", `color=c=0x${values.cover}:s=256x256:d=0.04`]
    : [];
  const map = values.cover !== undefined
    ? ["-map", "0:a", "-map", "1:v", "-c:v", "png", "-disposition:v", "attached_pic"]
    : [];
  const ffmpeg = command("ffmpeg", {
    args: [
      ...["-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "pipe:0"],
      ...cover,
      ...map,
      ...["-ac", "2", "-metadata", `title=${values.title}`, "-metadata", "artist=roxr-aero"],
      ...["-metadata", "album=Test Tones", path],
    ],
    stdin: "piped",
  }).spawn();

  const writer = ffmpeg.stdin.getWriter();
  await writer.write(new Uint8Array(samples.buffer));
  await writer.close();
  const status = await ffmpeg.status;
  if (!status.success) Deno.exit(1);
  console.log(`${path}: ${seconds} s from ${from} s`);
}
