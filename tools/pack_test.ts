import { inflateRawSync } from "node:zlib";

import { assert, assertEquals } from "../renderer/tests/assert.ts";
import { badName, crc32, entriesOf, pack } from "./pack.ts";
import { command } from "../vendor/rox-three/tools/spawn.ts";

const SCRATCH = ".cache/pack-test";

async function scratch(name: string, files: Record<string, string>, modes: Record<string, number> = {}) {
  const dir = `${SCRATCH}/${name}`;
  await Deno.remove(dir, { recursive: true }).catch(() => {});
  for (const [path, text] of Object.entries(files)) {
    const full = `${dir}/src/${path}`;
    await Deno.mkdir(full.replace(/\/[^/]*$/, ""), { recursive: true });
    await Deno.writeTextFile(full, text);
    if (modes[path] !== undefined) await Deno.chmod(full, modes[path]);
  }
  return dir;
}

interface Read {
  name: string;
  data: Uint8Array;
  mode: number;
  time: number;
  date: number;
  method: number;
  madeBy: number;
}

/** Every entry by the central directory, inflated and checked against its CRC. */
function read(bytes: Uint8Array): Read[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assertEquals(view.getUint32(end, true), 0x06054b50);

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out: Read[] = [];

  for (let i = 0; i < count; i++) {
    assertEquals(view.getUint32(at, true), 0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));

    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = new Uint8Array(inflateRawSync(bytes.subarray(start, start + packed)));
    assertEquals(crc32(data), crc, name);

    out.push({
      name,
      data,
      mode: view.getUint32(at + 38, true) >>> 16,
      time: view.getUint16(at + 12, true),
      date: view.getUint16(at + 14, true),
      method,
      madeBy: view.getUint16(at + 4, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  return out;
}

Deno.test("the CRC is the zip one", () => {
  assertEquals(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

Deno.test("a folder packs sorted, deflated, stamped 1980 and with each file's mode", async () => {
  const dir = await scratch("roundtrip", {
    "plugin.json": "{}",
    "bin/run": "#!/bin/sh\n",
    "previews/a.png": "png",
    "B.txt": "upper",
    "empty": "",
  }, { "bin/run": 0o755, "plugin.json": 0o644 });

  await pack(`${dir}/src`, `${dir}/out.roxp`);
  const entries = read(await Deno.readFile(`${dir}/out.roxp`));

  assertEquals(entries.map((e) => e.name), ["B.txt", "bin/run", "empty", "plugin.json", "previews/a.png"]);
  assertEquals(new TextDecoder().decode(entries[1].data), "#!/bin/sh\n");
  assertEquals(entries[2].data.length, 0);
  assertEquals(entries[1].mode, 0o100755);
  assertEquals(entries[3].mode, 0o100644);
  assert(entries.every((e) => e.method === 8 && e.time === 0 && e.date === 0x21), "deflated, 1980-01-01");
  assert(entries.every((e) => e.madeBy >> 8 === 3), "made on Unix, so the mode is read");
});

Deno.test("packing twice gives the same bytes, whatever the files' times", async () => {
  const dir = await scratch("stable", { "workspace.json": "{}", "assets/a.png": "alpha" });

  await pack(`${dir}/src`, `${dir}/first.roxw`);
  await Deno.utime(`${dir}/src/assets/a.png`, 1, 1);
  await pack(`${dir}/src`, `${dir}/second.roxw`);

  assertEquals(await Deno.readFile(`${dir}/first.roxw`), await Deno.readFile(`${dir}/second.roxw`));
});

Deno.test("what the OS writes stays out, as rox leaves it out of a plugin", async () => {
  const dir = await scratch("skipped", { "plugin.json": "{}", ".DS_Store": "x", "sub/Thumbs.db": "x" });

  assertEquals((await entriesOf(`${dir}/src`)).map((e) => e.name), ["plugin.json"]);
});

Deno.test("a link or two names that differ only by case are refused", async () => {
  const linked = await scratch("link", { "plugin.json": "{}" });
  // Through ln, since Deno.symlink wants the whole filesystem writable.
  const ln = await command("ln", { args: ["-s", "plugin.json", `${linked}/src/link`] }).output();
  assert(ln.success, "ln made the link");
  const why = await entriesOf(`${linked}/src`).then(() => "", (e) => String(e));
  assert(why.includes("symlink"), why);

  const cased = await scratch("case", { "a.txt": "one", "A.TXT": "two" });
  const caseWhy = await entriesOf(`${cased}/src`).then(() => "", (e) => String(e));
  assert(caseWhy.includes("only by case"), caseWhy);
});

Deno.test("a name rox refuses is refused for the reason rox gives", () => {
  const refused: [string, string][] = [
    ["../evil.txt", ".."],
    ["/etc/evil", "absolute"],
    ["C:evil.txt", "colon"],
    ["assets\\a.png", "backslash"],
    ["assets//a.png", "empty component"],
    ["a/./b", "."],
    ["CON", "Windows reserves"],
    ["assets/nul.png", "Windows reserves"],
    ["Com1.txt", "Windows reserves"],
    ["dot.", "Windows reserves"],
    ["space ", "Windows reserves"],
    ["zero\u200b.png", "direction"],
    ["a\u0007.txt", "direction"],
    ["gnp\u202e.exe", "direction"],
  ];
  for (const [name, reason] of refused) {
    const why = badName(name);
    assert(why !== null && why.includes(reason), `${JSON.stringify(name)}: ${why}`);
  }

  for (const name of ["console.txt", "com0.txt", "lpt10", "nullable.json", "previews/day.webp", "été.png"]) {
    assertEquals(badName(name), null, name);
  }
});
