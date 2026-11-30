// Builds Aero's two files into dist/: the look as Aero.roxw and its renderer
// as roxr-aero.roxr, with their sha256 sums in dist/SHA256SUMS.
//
//   deno task build              both
//   deno task build renderer     only the renderer, as dist/roxr-aero/ and its .roxr
//   deno task build look         only the look
//
// The renderer's version is deno.json's `version`; the look's is VERSION in
// look/aero_workspace.py.

import { entriesOf, pack } from "../vendor/rox-three/tools/pack.ts";
import { command } from "../vendor/rox-three/tools/spawn.ts";

const ID = "roxr-aero";
const LOOK = "Aero";

const only = Deno.args[0];
if (only !== undefined && only !== "renderer" && only !== "look") {
  console.error("usage: deno task build [renderer | look]");
  Deno.exit(2);
}

async function run(program: string, args: string[], env: Record<string, string> = {}) {
  const done = await command(program, { args, env, stdout: "inherit", stderr: "inherit" }).output();
  if (!done.success) Deno.exit(1);
}

async function sha256(path: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await Deno.readFile(path));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

await Deno.mkdir("dist", { recursive: true });
const built: string[] = [];

if (only !== "look") {
  const { version } = JSON.parse(await Deno.readTextFile("deno.json"));
  await run("deno", [
    "run",
    "--allow-read",
    "--allow-write=dist,.cache",
    "--allow-run=deno",
    "--allow-env",
    "vendor/rox-three/tools/package.ts",
    "renderer/src/aero.ts",
    "--id",
    ID,
    "--version",
    version,
    "--license",
    "MIT OR Apache-2.0",
  ]);
  built.push(`${ID}.roxr`);
}

if (only !== "renderer") {
  // Staged under .cache, so the folder that's packed holds only what the script wrote.
  const staged = `.cache/${LOOK}`;
  await run("python3", ["look/aero_workspace.py", staged], { PYTHONDONTWRITEBYTECODE: "1" });

  // The archive keeps each file's mode, so it's set here rather than left to
  // the umask of whoever builds it.
  for (const entry of await entriesOf(staged)) await Deno.chmod(entry.path, 0o644);
  await pack(staged, `dist/${LOOK}.roxw`);
  built.push(`${LOOK}.roxw`);
}

// A sum for every package in dist/, so a partial build keeps the other's line.
const sums: string[] = [];
for (const file of [`${LOOK}.roxw`, `${ID}.roxr`]) {
  const path = `dist/${file}`;
  const size = await Deno.stat(path).then((stat) => stat.size).catch(() => null);
  if (size === null) continue;

  const sum = await sha256(path);
  sums.push(`${sum}  ${file}`);
  if (built.includes(file)) console.log(`${path}: ${size} bytes, sha256 ${sum}`);
}
await Deno.writeTextFile("dist/SHA256SUMS", sums.join("\n") + "\n");
