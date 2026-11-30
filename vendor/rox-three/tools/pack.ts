// rox's archive rules (`rox_package::pack`). Deflate differs from roxctl's (miniz_oxide, zlib); entries and folder hash match.

import { deflateRawSync } from "node:zlib";

/** Written by the OS, never part of a package: rox skips them when it hashes and packs one. */
export const SKIPPED = [".DS_Store", "Thumbs.db", "desktop.ini"];

const KINDS: Record<string, { noun: string; manifest: string }> = {
  roxp: { noun: "plugin", manifest: "plugin.json" },
  roxr: { noun: "renderer", manifest: "renderer.json" },
};

export interface Entry {
  name: string;
  path: string;
  mode: number;
}

/** The controls, bidi marks, separators and zero-width characters rox's `text::misleads` refuses. */
const MISLEADS = /[\p{Cc}\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]/u;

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

    // Deno returns a name that isn't UTF-8 with U+FFFD in place of the bytes. rox refuses such a name.
    if (item.name.includes("\uFFFD") && (await Deno.lstat(path).then(() => false, () => true))) {
      throw new Error(`${name}: not a UTF-8 name`);
    }

    // rox refuses a package holding a link rather than follow it out of the folder.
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

export async function badKind(entries: Entry[], out: string): Promise<string | null> {
  const ext = out.match(/\.([^./\\]+)$/)?.[1]?.toLowerCase() ?? "";
  const kind = KINDS[ext];
  if (kind === undefined) return null;

  const other = ext === "roxr" ? KINDS.roxp : KINDS.roxr;
  const named = entries.find((entry) => entry.name === kind.manifest) ??
    entries.find((entry) => entry.name === other.manifest);
  if (named === undefined) return `the package holds no ${kind.manifest}`;

  // rox reads a missing or null `capabilities.renderer` as a plugin.
  let declared = named.name === kind.manifest ? kind : other;
  try {
    const document = JSON.parse(await Deno.readTextFile(named.path));
    declared = document?.capabilities?.renderer == null ? KINDS.roxp : KINDS.roxr;
  } catch {
  }

  if (named.name === kind.manifest && declared === kind) return null;

  const [shipsAs] = Object.entries(KINDS).find(([, k]) => k === declared)!;
  return `This is a ${declared.noun}. A ${declared.noun} ships as a .${shipsAs} file with a ${declared.manifest} manifest.`;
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

const MADE_BY = (3 << 8) | 20;
const NEEDED = 20;
const DEFLATED = 8;
const UTF8_NAME = 1 << 11;
const REGULAR = 0o100000;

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

async function inside(out: string, folder: string): Promise<boolean> {
  const parent = out.includes("/") ? out.replace(/\/[^/]*$/, "") || "/" : ".";
  const base = out.replace(/^.*\//, "");
  const [dir, real] = await Promise.all([Deno.realPath(parent), Deno.realPath(folder)]);

  return `${dir}/${base}`.startsWith(`${real}/`);
}

export async function pack(folder: string, out: string): Promise<Entry[]> {
  if (await inside(out, folder)) {
    throw new Error(`the package can't go inside ${folder.replace(/\/$/, "").replace(/^.*\//, "")}/`);
  }

  const entries = await entriesOf(folder);
  if (entries.length > 0xffff) throw new Error(`${folder} holds more files than one archive takes`);

  const wrong = await badKind(entries, out);
  if (wrong !== null) throw new Error(wrong);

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
