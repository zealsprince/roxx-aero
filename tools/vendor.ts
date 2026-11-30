const PICK = [
  "src/",
  "preview/headless.ts",
  "preview/synth.ts",
  "preview/covers.ts",
  "preview/palettes.ts",
  "preview/gestures.ts",
  "tools/package.ts",
  "tools/manifest.ts",
  "tools/pack.ts",
  "tools/previews.ts",
  "tools/shoot.ts",
  "tools/spawn.ts",
  "tools/measure.py",
  "tools/drive.py",
];

const from = (Deno.args[0] ?? "../roxr-three").replace(/\/$/, "");
const into = "vendor/rox-three";

try {
  await Deno.stat(`${from}/src/host.ts`);
} catch {
  console.error(`no rox-three at ${from}: name its folder, like deno task vendor ../roxr-three`);
  Deno.exit(2);
}

async function files(path: string): Promise<string[]> {
  if (!path.endsWith("/")) return [path];

  const found: string[] = [];
  for await (const entry of Deno.readDir(`${from}/${path}`)) {
    const inner = `${path}${entry.name}${entry.isDirectory ? "/" : ""}`;
    found.push(...(await files(inner)));
  }
  return found;
}

const copied = (await Promise.all(PICK.map(files))).flat().sort();

await Deno.remove(into, { recursive: true }).catch(() => {});
const hash = new Uint8Array(32);
for (const file of copied) {
  const bytes = await Deno.readFile(`${from}/${file}`);
  await Deno.mkdir(`${into}/${file.replace(/\/[^/]*$/, "")}`, { recursive: true });
  await Deno.writeFile(`${into}/${file}`, bytes);

  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new Uint8Array([...new TextEncoder().encode(file), ...bytes])),
  );
  digest.forEach((b, i) => hash[i] ^= b);
}

const hex = [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
const real = await Deno.realPath(from);
const version = await Deno.readTextFile(`${from}/deno.json`).then(
  (text) => JSON.parse(text).version as string | undefined,
  () => undefined,
);
await Deno.writeTextFile(
  `${into}/SOURCE`,
  `rox-three${version !== undefined ? ` ${version}` : ""}, copied from ${real} on ${
    new Date().toISOString().slice(0, 10)
  }\n${copied.length} files, sha256 xor ${hex}\n`,
);
console.log(`${into}: ${copied.length} files from ${real}`);
