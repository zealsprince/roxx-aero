// Covers for previews and checks, made in code: 256 by 256 RGBA, top row
// first, as rox writes them into the cover mapping. An image file goes
// through ffmpeg instead, letterboxed the way rox does it.

import { command } from "../tools/spawn.ts";

type Rgb = readonly [number, number, number];

const SCHEMES: Record<string, readonly [Rgb, Rgb, Rgb]> = {
  sunset: [[250, 110, 60], [120, 30, 110], [255, 220, 120]],
  ocean: [[20, 70, 160], [10, 180, 170], [230, 250, 255]],
  forest: [[30, 90, 50], [10, 30, 20], [210, 230, 90]],
};

export const COVER_NAMES = Object.keys(SCHEMES);

/** A generated cover: a gradient with diagonal stripes and a bright disc. */
export function generatedCover(name: string): Uint8Array {
  const scheme = SCHEMES[name];
  if (scheme === undefined) throw new Error(`no cover called ${name}: ${COVER_NAMES.join(", ")}`);

  const [top, bottom, spot] = scheme;
  const pixels = new Uint8Array(256 * 256 * 4);

  for (let y = 0; y < 256; y++) {
    const t = y / 255;
    for (let x = 0; x < 256; x++) {
      const inside = (x - 170) ** 2 + (y - 90) ** 2 < 55 * 55;
      const stripe = (x + y) % 64 < 10;
      const at = (y * 256 + x) * 4;

      for (let c = 0; c < 3; c++) {
        const base = top[c] + (bottom[c] - top[c]) * t;
        pixels[at + c] = inside ? spot[c] : Math.min(base + (stripe ? 40 : 0), 255);
      }
      pixels[at + 3] = 255;
    }
  }
  return pixels;
}

/** An image's first picture, or an audio file's embedded cover, scaled to fit 256 by 256 and centred on transparency. */
export async function coverFromFile(path: string): Promise<Uint8Array> {
  const ffmpeg = command("ffmpeg", {
    args: [
      ...["-v", "error", "-i", path, "-map", "0:v:0", "-frames:v", "1"],
      ...["-vf", "scale=256:256:force_original_aspect_ratio=decrease,pad=256:256:-1:-1:color=0x00000000"],
      ...["-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
    ],
    stdout: "piped",
    stderr: "piped",
  });

  const { success, stdout, stderr } = await ffmpeg.output();
  if (!success || stdout.length !== 256 * 256 * 4) {
    throw new Error(`ffmpeg found no picture in ${path}: ${new TextDecoder().decode(stderr).trim()}`);
  }
  return stdout;
}
