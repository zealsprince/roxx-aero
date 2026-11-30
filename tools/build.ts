import { entriesOf, pack } from "../vendor/rox-three/tools/pack.ts";
import { command } from "../vendor/rox-three/tools/spawn.ts";

const ID = "zealsprince-aero";
const LOOK = "Aero";
const LOOK_ID = "zealsprince-aero";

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
  const staged = `.cache/${LOOK}`;
  await run("python3", ["look/aero_workspace.py", staged], { PYTHONDONTWRITEBYTECODE: "1" });

  for (const entry of await entriesOf(staged)) await Deno.chmod(entry.path, 0o644);
  await pack(staged, `dist/${LOOK_ID}.roxw`);
  built.push(`${LOOK_ID}.roxw`);
}

const sums: string[] = [];
for (const file of [`${LOOK_ID}.roxw`, `${ID}.roxr`]) {
  const path = `dist/${file}`;
  const size = await Deno.stat(path).then((stat) => stat.size).catch(() => null);
  if (size === null) continue;

  const sum = await sha256(path);
  sums.push(`${sum}  ${file}`);
  if (built.includes(file)) console.log(`${path}: ${size} bytes, sha256 ${sum}`);
}
await Deno.writeTextFile("dist/SHA256SUMS", sums.join("\n") + "\n");
