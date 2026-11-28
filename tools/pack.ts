// Packs a folder as one of rox's package files, a .roxw or a .roxp, with the
// archive rules rox's own packer keeps (`rox_package::pack` and
// `rox_plugins::package::pack` in rox): every file under the folder, the
// names rox would refuse refused here first, entries sorted by name, each
// deflated, stamped 1980-01-01 00:00 and carrying its Unix permission bits,
// and no directory entries. The same folder packs to the same bytes on
// every run with the same Deno.
//
//   deno run --allow-read --allow-write tools/pack.ts <folder> <out file>
//
// The bytes aren't roxctl's: rox deflates through miniz_oxide and this
// through Deno's zlib, so the compressed streams differ. What rox reads out
// of the archive is the same, entry for entry, and so is the hash a plugin
// is trusted under. tools/check-with-rox.sh compares the two.

import { deflateRawSync } from "node:zlib";

/** Written by the OS, never part of a package: rox skips them when it hashes and packs a plugin. */
export const SKIPPED = [".DS_Store", "Thumbs.db", "desktop.ini"];

export interface Entry {
  /** Forward slashes, relative to the folder. */
  name: string;
  path: string;
  /** The Unix permission bits, 0o644 where the platform has none. */
  mode: number;
}

/**
 * A control, a bidi mark, a line or paragraph separator, or a zero-width
 * character, the set rox's `text::misleads` refuses in a name.
 */
const MISLEADS = /[\p{Cc}\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]/u;

/** Why rox would refuse `name` as an entry, or null when it takes it. */
export function badName(name: string): string | null {
  if (name === "") return "an empty name";
  if (MISLEADS.test(name)) {
    return `${JSON.stringify(name)} holds a control, direction or zero-width character`;
  }
  if (name.includes("\\")) return `${name} holds a backslash`;
  if (name.startsWith("/")) return `${name} is an absolute path`;
  if (name.includes(":")) return `${name} holds a colon`;

  for (const part of name.split("/")) {
    if (part === "") return `${name} holds an empty component`;
    if (part === "." || part === "..") return `${name} holds a ${part} component`;
    if (reserved(part)) return `${name} holds ${part}, a name Windows reserves`;
  }

  return null;
}

function reserved(part: string): boolean {
  if (part.endsWith(".") || part.endsWith(" ")) return true;

  const stem = part.split(".")[0].replace(/ +$/, "").toUpperCase();
  return ["CON", "PRN", "AUX", "NUL"].includes(stem) || /^(COM|LPT)[1-9]$/.test(stem);
}

const utf8 = new TextEncoder();

/** Byte order of the UTF-8 names, which is how rox sorts them. */
function byBytes(a: string, b: string): number {
  const [x, y] = [utf8.encode(a), utf8.encode(b)];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return x.length - y.length;
}

/** Every file under `folder`, sorted, refused on anything rox's packer refuses. */
export async function entriesOf(folder: string): Promise<Entry[]> {
  const out: Entry[] = [];
  await walk(folder, "", out);
  out.sort((a, b) => byBytes(a.name, b.name));

  const folded = new Set<string>();
  for (const entry of out) {
    const bad = badName(entry.name);
    if (bad !== null) throw new Error(bad);

    // Windows and a default macOS volume fold these onto one file.
    if (folded.has(entry.name.toLowerCase())) {
      throw new Error(`${entry.name} differs from another name only by case`);
    }
    folded.add(entry.name.toLowerCase());
  }

  return out;
}

async function walk(dir: string, prefix: string, out: Entry[]) {
  for await (const item of Deno.readDir(dir)) {
    const name = `${prefix}${item.name}`;
    const path = `${dir}/${item.name}`;

    // rox refuses a plugin holding a link rather than follow it out of the folder.
    if (item.isSymlink) throw new Error(`${name} is a symlink`);

    if (item.isDirectory) {
      await walk(path, `${name}/`, out);
      continue;
    }
    if (SKIPPED.includes(item.name)) continue;

    const mode = (await Deno.stat(path)).mode;
    out.push({ name, path, mode: mode === null ? 0o644 : mode & 0o777 });
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 1980-01-01 00:00:00 in DOS form, the time rox stamps on every entry.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

// Made by Unix (3), spec 2.0, so a reader takes the high half of the
// external attributes as the file's mode.
const MADE_BY = (3 << 8) | 20;
const NEEDED = 20;
const DEFLATED = 8;
const UTF8_NAME = 1 << 11;
const REGULAR = 0o100000;

/** The archive's bytes for `entries`, read from disk in the order given. */
export async function zip(entries: Entry[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const data = await Deno.readFile(entry.path);
    const packed = new Uint8Array(deflateRawSync(data, { level: 6 }));
    const name = utf8.encode(entry.name);
    const flags = /^[\x20-\x7e]*$/.test(entry.name) ? 0 : UTF8_NAME;
    const crc = crc32(data);

    if (data.length > 0xffffffff || offset > 0xffffffff) throw new Error(`${entry.name}: too large to pack`);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, NEEDED, true);
    local.setUint16(6, flags, true);
    local.setUint16(8, DEFLATED, true);
    local.setUint16(10, DOS_TIME, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);

    const head = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x02014b50, true);
    head.setUint16(4, MADE_BY, true);
    head.setUint16(6, NEEDED, true);
    head.setUint16(8, flags, true);
    head.setUint16(10, DEFLATED, true);
    head.setUint16(12, DOS_TIME, true);
    head.setUint16(14, DOS_DATE, true);
    head.setUint32(16, crc, true);
    head.setUint32(20, packed.length, true);
    head.setUint32(24, data.length, true);
    head.setUint16(28, name.length, true);
    head.setUint32(38, ((REGULAR | entry.mode) << 16) >>> 0, true);
    head.setUint32(42, offset, true);

    parts.push(new Uint8Array(local.buffer), name, packed);
    central.push(new Uint8Array(head.buffer), name);
    offset += 30 + name.length + packed.length;
  }

  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Packs `folder` into `out`, written whole or not at all. Answers the entries packed. */
export async function pack(folder: string, out: string): Promise<Entry[]> {
  const entries = await entriesOf(folder);
  if (entries.length > 0xffff) throw new Error(`${folder} holds more files than one archive takes`);

  const bytes = await zip(entries);
  const tmp = `${out}.tmp`;
  await Deno.writeFile(tmp, bytes);
  await Deno.rename(tmp, out);

  return entries;
}

if (import.meta.main) {
  const [folder, out] = Deno.args;
  if (folder === undefined || out === undefined) {
    console.error("usage: deno run --allow-read --allow-write tools/pack.ts <folder> <out file>");
    Deno.exit(2);
  }

  const entries = await pack(folder, out);
  console.log(`${out}: ${entries.length} files`);
}
