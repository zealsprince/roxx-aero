// The rules a package's previews are held to, rox's own (`rox_package::preview`
// in rox's rox-package crate, and "Screenshots" in its plugins doc): at most
// six, each a plain name under previews/, a PNG, JPEG or WebP whose content is
// the format its name says, at most 2 MiB and 3840 by 2160 pixels, with a
// caption of at most 120 characters. rox's packer refuses a package that
// breaks one and its reader skips the picture, so the packager refuses here
// first with the reason. Pure, so the tests run it on bytes.

import { MISLEADS } from "../src/settings.ts";
import type { Preview } from "../src/previews.ts";

export const DIR = "previews/";
export const MAX_COUNT = 6;
export const MAX_BYTES = 2 << 20;
export const MAX_SIDE = 3840;
export const MAX_PIXELS = 3840 * 2160;
export const CAPTION_MAX = 120;

export type Format = "png" | "jpeg" | "webp";

export interface Picture {
  format: Format;
  width: number;
  height: number;
}

const FORMATS: Record<string, Format> = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp" };

/** The name a preview's file goes under in the package: its own, inside previews/. */
export function packagedName(file: string): string {
  return DIR + file.replace(/^.*[/\\]/, "");
}

/** The format a name's extension says, without case, or null for one rox doesn't show. */
export function formatOf(name: string): Format | null {
  const ext = name.match(/\.([^./\\]+)$/)?.[1]?.toLowerCase();
  return ext === undefined ? null : FORMATS[ext] ?? null;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/**
 * Why rox would refuse this list, worded for the author, or null when it
 * takes it. This reads the declaration alone; `badPicture` reads each file.
 * It's stricter than rox in one place: rox reads a theme it doesn't know as
 * either, so a typo would quietly lose the hint, and this refuses it.
 */
export function badPreviews(previews: unknown): string | null {
  if (previews === undefined) return null;
  if (!Array.isArray(previews)) return "previews is a list of pictures";
  if (previews.length > MAX_COUNT) {
    return `${previews.length} previews are declared, and a package holds at most ${MAX_COUNT}`;
  }

  const seen = new Set<string>();
  for (const [at, preview] of (previews as Preview[]).entries()) {
    if (typeof preview !== "object" || preview === null || typeof preview.file !== "string") {
      return `preview ${at} has no file`;
    }

    const name = packagedName(preview.file);
    const plain = name.slice(DIR.length);
    if (plain === "" || plain === "." || plain === ".." || plain.includes(":") || MISLEADS.test(plain)) {
      return `${preview.file} isn't a plain name for a picture`;
    }
    if (bytes(plain) > 255) return `${preview.file}'s name is over 255 bytes`;
    if (formatOf(plain) === null) return `${preview.file} isn't a .png, .jpg or .webp file`;

    // Two files of one name from different folders would land on each other.
    if (seen.has(name.toLowerCase())) return `${name} is declared twice`;
    seen.add(name.toLowerCase());

    if (preview.caption !== undefined) {
      if (typeof preview.caption !== "string") return `${preview.file}'s caption isn't text`;
      if ([...preview.caption].length > CAPTION_MAX) {
        return `${preview.file}'s caption runs past ${CAPTION_MAX} characters`;
      }
    }
    if (preview.theme !== undefined && preview.theme !== "light" && preview.theme !== "dark") {
      return `${preview.file}'s theme is ${JSON.stringify(preview.theme)}: rox knows light and dark`;
    }
  }

  return null;
}

/** The format and size off the header alone, or why it isn't a picture rox shows. */
export function sniff(data: Uint8Array): Picture | string {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const ascii = (at: number, length: number) => String.fromCharCode(...data.subarray(at, at + length));

  // PNG: the signature, then IHDR's width and height, big-endian.
  if (data.length >= 24 && ascii(1, 3) === "PNG" && data[0] === 0x89 && ascii(12, 4) === "IHDR") {
    return fits({ format: "png", width: view.getUint32(16), height: view.getUint32(20) });
  }

  // JPEG: the markers in turn up to a start of frame, which holds the size.
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) {
    let at = 2;
    while (at + 9 < data.length) {
      if (data[at] !== 0xff) return "it's a JPEG whose markers don't read";
      const marker = data[at + 1];
      if (marker === 0xff) {
        at += 1;
        continue;
      }

      // Every SOF but the Huffman table, the arithmetic extension and its conditioning.
      const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (frame) {
        return fits({ format: "jpeg", width: view.getUint16(at + 7), height: view.getUint16(at + 5) });
      }

      const standalone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);
      at += standalone ? 2 : 2 + view.getUint16(at + 2);
    }
    return "it's a JPEG with no frame in it";
  }

  // WebP: a RIFF of WEBP, then a lossy, lossless or extended first chunk.
  if (data.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8 ") {
      return fits({
        format: "webp",
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      });
    }
    if (chunk === "VP8L") {
      const bits = view.getUint32(21, true);
      return fits({ format: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 });
    }
    if (chunk === "VP8X") {
      const u24 = (at: number) => data[at] | (data[at + 1] << 8) | (data[at + 2] << 16);
      return fits({ format: "webp", width: u24(24) + 1, height: u24(27) + 1 });
    }
    return `it's a WebP with a ${JSON.stringify(chunk)} chunk first`;
  }

  return "it isn't a PNG, JPEG or WebP picture";
}

function fits(picture: Picture): Picture | string {
  const { width, height } = picture;
  if (width === 0 || height === 0) return "it has no pixels";
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    return `${width} by ${height} is past the ${MAX_SIDE} by 2160 a preview may be`;
  }
  return picture;
}

/** Why rox would refuse the picture at `name` holding `data`, or what it is. */
export function checkPicture(name: string, data: Uint8Array): Picture | string {
  if (data.length > MAX_BYTES) {
    return `${name} is ${(data.length / 1_000_000).toFixed(1)} MB, over the ${
      (MAX_BYTES / 1_000_000).toFixed(1)
    } MB a preview may be`;
  }

  const picture = sniff(data);
  if (typeof picture === "string") return `${name}: ${picture}`;
  if (picture.format !== formatOf(name)) {
    return `${name} holds a ${picture.format} picture under another format's name`;
  }
  return picture;
}

/** The previews as renderer.json's `meta.previews` carries them. */
export function previewsJson(previews: readonly Preview[]): Record<string, string>[] {
  return previews.map((preview) => ({
    file: packagedName(preview.file),
    ...(preview.caption !== undefined && preview.caption !== "" ? { caption: preview.caption } : {}),
    ...(preview.theme !== undefined ? { theme: preview.theme } : {}),
  }));
}
