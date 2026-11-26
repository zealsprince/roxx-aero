// Deno refuses a scoped --allow-run to any child that would inherit
// LD_LIBRARY_PATH or the like, since those can load code into it. The dev
// shell sets LD_LIBRARY_PATH for the Vulkan loader, so children get the
// environment without the loader variables, which ffmpeg and deno don't need.

const LOADER = /^(LD_|DYLD_)/;

export function command(program: string, options: Deno.CommandOptions): Deno.Command {
  const env = Object.fromEntries(Object.entries(Deno.env.toObject()).filter(([name]) => !LOADER.test(name)));
  return new Deno.Command(program, { ...options, clearEnv: true, env: { ...env, ...options.env } });
}
