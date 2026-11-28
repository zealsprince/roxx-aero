// What each part of the scene costs: packages the scene whole, without each
// part in turn, and with only the sky, runs each under rox's stand-in host
// through rox-three's measuring wrapper, and prints a table. One run at a
// time, since they share the GPU.
//
//   deno task costs ../rox/examples/renderers/standin.py [--size 1920x1080] [--seconds 20]

import { parseArgs } from "node:util";

import { command } from "../vendor/rox-three/tools/spawn.ts";

const { values, positionals } = parseArgs({
  args: Deno.args,
  allowPositionals: true,
  options: {
    size: { type: "string", default: "1920x1080" },
    seconds: { type: "string", default: "20" },
  },
});

const standin = positionals[0] ?? Deno.env.get("ROX_STANDIN");
if (standin === undefined) {
  console.error("usage: deno task costs <rox's examples/renderers/standin.py> [--size WxH] [--seconds S]");
  Deno.exit(2);
}

const ALL = ["orbs", "bubbles", "motes", "flare", "bloom"];
const variants: [string, string[]][] = [
  ["everything", []],
  ...ALL.map((part): [string, string[]] => [`without ${part}`, [part]]),
  ["the sky alone", ALL],
];

const decoder = new TextDecoder();
const rows: string[] = [];

for (const [name, without] of variants) {
  const id = `roxr-aero-${without.length === 0 ? "all" : without.length === ALL.length ? "sky" : without[0]}`;
  const entry = `renderer/.cache/${id}.ts`;
  await Deno.mkdir("renderer/.cache", { recursive: true });
  await Deno.writeTextFile(
    entry,
    `import { makeAero } from "../src/aero.ts";\nexport { manifest } from "../src/aero.ts";\nexport default makeAero(${
      JSON.stringify(without)
    });\n`,
  );

  const packaged = await command("deno", {
    args: ["run", "-A", "vendor/rox-three/tools/package.ts", entry, "--id", id],
    stdout: "null",
    stderr: "piped",
  }).output();
  if (!packaged.success) {
    console.error(decoder.decode(packaged.stderr));
    Deno.exit(1);
  }

  const measured = await command("python3", {
    args: [
      "vendor/rox-three/tools/measure.py",
      ...["--standin", standin, "--seconds", values.seconds, "--size", values.size],
      ...["--spectrum", "--palette", `dist/${id}`],
    ],
    stdout: "piped",
    stderr: "null",
  }).output();

  const report = JSON.parse(decoder.decode(measured.stdout));
  const fps = report.host_fps.length > 0 ? Math.min(...report.host_fps) : 0;
  rows.push(
    `| ${name.padEnd(16)} | ${String(fps).padStart(5)} | ${
      String(report.host_main_thread_ms).padStart(6)
    } ms | ${
      String(report.renderer_cpu_drawing_pct).padStart(5)
    }% | ${report.renderer_rss_mb_max} MB | ${report.torn} / ${report.refused} |`,
  );
  console.error(rows.at(-1));
  await Deno.remove(`dist/${id}`, { recursive: true });
}

console.log(`at ${values.size}, ${values.seconds} s each\n`);
console.log("| Scene            |   fps | main thread | CPU    | RSS    | torn / refused |");
console.log("| ---------------- | ----- | ----------- | ------ | ------ | -------------- |");
for (const row of rows) console.log(row);
