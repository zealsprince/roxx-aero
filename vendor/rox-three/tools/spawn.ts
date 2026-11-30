// Deno refuses a scoped --allow-run to a child that inherits LD_LIBRARY_PATH, so children get the environment without it.

const LOADER = /^(LD_|DYLD_)/;

export function command(program: string, options: Deno.CommandOptions): Deno.Command {
  const env = Object.fromEntries(Object.entries(Deno.env.toObject()).filter(([name]) => !LOADER.test(name)));
  return new Deno.Command(program, { ...options, clearEnv: true, env: { ...env, ...options.env } });
}
